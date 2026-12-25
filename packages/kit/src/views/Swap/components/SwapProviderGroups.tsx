import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Select, SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapProviderSort } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

import { SwapTestIDs } from '../testIDs';
import { isSwapQuoteAvailable } from '../utils/swapErrorUtils';

export const SWAP_PROVIDER_LIST_DATA_SET = platformEnv.isNative
  ? undefined
  : { 'swap-provider-list': 'true' };

export function useSwapProviderGroups(
  quotes: IFetchQuoteResult[],
  fromTokenAmount?: string,
  quoteContextKey?: string,
  isFetching = false,
) {
  const groups = useMemo(() => {
    const availableList: IFetchQuoteResult[] = [];
    const unavailableList: IFetchQuoteResult[] = [];
    for (const quote of quotes) {
      if (isSwapQuoteAvailable(quote, fromTokenAmount)) {
        availableList.push(quote);
      } else {
        unavailableList.push(quote);
      }
    }
    return { availableList, unavailableList };
  }, [quotes, fromTokenAmount]);

  const [expansion, setExpansion] = useState<{
    contextKey?: string;
    defaultExpanded: boolean;
    expanded: boolean;
  }>();
  const pendingReveal = useRef(false);

  // An empty or partial refresh cannot prove that the last available quote is gone.
  const current =
    expansion?.contextKey === quoteContextKey ? expansion : undefined;
  const defaultExpanded =
    groups.availableList.length === 0 &&
    (isFetching
      ? !!current?.defaultExpanded
      : groups.unavailableList.length > 0);
  const sameMode = current?.defaultExpanded === defaultExpanded;
  const expanded = sameMode ? current.expanded : defaultExpanded;

  useEffect(() => {
    if (sameMode || (!expansion && !defaultExpanded)) {
      return;
    }
    pendingReveal.current = false;
    setExpansion(
      defaultExpanded
        ? { contextKey: quoteContextKey, defaultExpanded, expanded: true }
        : undefined,
    );
  }, [defaultExpanded, expansion, quoteContextKey, sameMode]);

  const toggle = () => {
    pendingReveal.current = !expanded;
    setExpansion({
      contextKey: quoteContextKey,
      defaultExpanded,
      expanded: !expanded,
    });
  };

  // Reveal only on opening, never on subsequent quote updates.
  const consumeRevealRequest = useCallback(() => {
    if (!expanded || !pendingReveal.current) {
      return false;
    }
    pendingReveal.current = false;
    return true;
  }, [expanded]);

  const firstItemRef = useCallback(
    (node: unknown) => {
      if (!(node instanceof HTMLElement) || !consumeRevealRequest()) {
        return;
      }
      // WebKit can scroll the page as well as the list with scrollIntoView.
      const list = node.closest<HTMLElement>('[data-swap-provider-list]');
      if (!list) {
        return;
      }
      const card = node.getBoundingClientRect();
      const viewport = list.getBoundingClientRect();
      const marginBottom =
        Number.parseFloat(getComputedStyle(node).marginBottom) || 0;
      const delta = Math.min(
        card.bottom + marginBottom - viewport.bottom,
        card.top - viewport.top,
      );
      if (delta > 0) {
        list.scrollBy({ top: delta, behavior: 'smooth' });
      }
    },
    [consumeRevealRequest],
  );

  return {
    ...groups,
    unavailable: {
      expanded,
      toggle,
      consumeNativeReveal: platformEnv.isNative
        ? consumeRevealRequest
        : undefined,
      firstItemRef: platformEnv.isNative ? undefined : firstItemRef,
    },
  };
}

export function SwapProviderSortSelect({
  size,
  sort,
  onChange,
}: {
  size: 'small' | 'medium';
  sort: ESwapProviderSort;
  onChange: (value: ESwapProviderSort) => void;
}) {
  const intl = useIntl();
  const swapProviderSortSelectItems = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.provider_recommend }),
        value: ESwapProviderSort.RECOMMENDED,
      },
      {
        label: intl.formatMessage({ id: ETranslations.provider_sort_item_gas }),
        value: ESwapProviderSort.GAS_FEE,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.provider_sort_item_swap_duration,
        }),
        value: ESwapProviderSort.SWAP_DURATION,
      },
      {
        label: intl.formatMessage({
          id: ETranslations.provider_sort_item_received,
        }),
        value: ESwapProviderSort.RECEIVED,
      },
    ],
    [intl],
  );

  return (
    <Select
      testID="swap-select"
      title={intl.formatMessage({
        id: ETranslations.provider_sort_title,
      })}
      items={swapProviderSortSelectItems}
      onChange={onChange}
      value={sort}
      renderTrigger={({ value, label, placeholder }) => (
        <Button
          testID="swap-btn"
          alignSelf="flex-start"
          variant="tertiary"
          size={size}
          mt={size === 'medium' ? '$1' : undefined}
          icon="FilterSortSolid"
          iconAfter="ChevronDownSmallOutline"
        >
          <SizableText size={size === 'small' ? '$bodySm' : '$bodyMd'}>
            {value ? label : placeholder}
          </SizableText>
        </Button>
      )}
    />
  );
}

export function SwapUnavailableProvidersHeader({
  size,
  expanded,
  onPress,
}: {
  size: 'small' | 'medium';
  expanded: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  return (
    <YStack minHeight="$10" justifyContent="center" alignItems="flex-start">
      <Button
        testID={SwapTestIDs.unavailableProvidersToggle}
        variant="tertiary"
        size={size}
        icon="MinusCircleOutline"
        aria-expanded={expanded}
        iconAfter={
          expanded ? 'ChevronDownSmallOutline' : 'ChevronRightSmallOutline'
        }
        onPress={onPress}
      >
        <SizableText
          size={size === 'small' ? '$bodySm' : '$bodyMd'}
          color="$textSubdued"
        >
          {intl.formatMessage({ id: ETranslations.provider_unavailable })}
        </SizableText>
      </Button>
    </YStack>
  );
}
