import { useCallback } from 'react';

import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useUniversalSearchActions } from '@onekeyhq/kit/src/states/jotai/contexts/universalSearch';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  EUniversalSearchSource,
  IUniversalSearchCustomerSupport,
} from '@onekeyhq/shared/types/search';

const CUSTOMER_SUPPORT_ITEM_ID = 'customer-support';

interface IUniversalSearchCustomerSupportItemProps {
  item: IUniversalSearchCustomerSupport;
  getSearchInput: () => string;
  source: EUniversalSearchSource;
}

export function UniversalSearchCustomerSupportItem({
  item,
  getSearchInput,
  source,
}: IUniversalSearchCustomerSupportItemProps) {
  const navigation = useAppNavigation();
  const universalSearchActions = useUniversalSearchActions();
  const { title } = item.payload;

  const handlePress = useCallback(async () => {
    defaultLogger.universalSearch.search.universalSearchClick({
      source,
      searchText: getSearchInput(),
      type: item.type,
      itemId: CUSTOMER_SUPPORT_ITEM_ID,
      itemTitle: title,
    });

    // Close search first, like a settings result, so support opens over the
    // page the search started from.
    navigation.pop();
    await timerUtils.wait(300);
    void showIntercom();

    await timerUtils.wait(10);
    universalSearchActions.current.addIntoRecentSearchList({
      id: CUSTOMER_SUPPORT_ITEM_ID,
      text: title,
      type: item.type,
      timestamp: Date.now(),
    });
  }, [
    getSearchInput,
    item.type,
    navigation,
    source,
    title,
    universalSearchActions,
  ]);

  return (
    <ListItem
      testID="universal-search-customer-support-item"
      icon="HelpSupportOutline"
      title={title}
      drillIn
      onPress={handlePress}
    />
  );
}
