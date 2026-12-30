import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { type IPageScreenProps, Page } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EChainSelectorPages,
  IChainSelectorParamList,
  IMultiNetworkSelectorRouteParams,
} from '@onekeyhq/shared/src/routes';

import { useNetworkOptions } from '../../hooks/useNetworkOptions';

import { MultiNetworkSelectorContent } from './MultiNetworkSelectorContent';

export { MultiNetworkSelectorContent };

export type IMultiNetworkSelectorProps = IMultiNetworkSelectorRouteParams;

export function MultiNetworkSelector({
  title,
  searchPlaceholder,
  selectAllLabel,
  networkIds,
  selectedNetworkIds: initialSelectedNetworkIds,
  networkSubtitleMap,
  topAlert,
  onSelectedNetworkIdsChange,
  confirmButtonText,
  cancelButtonText,
  emptyText,
}: IMultiNetworkSelectorProps) {
  const intl = useIntl();
  const [selectedNetworkIds, setSelectedNetworkIds] = useState(
    initialSelectedNetworkIds,
  );
  const [searchText, setSearchText] = useState('');
  const { networks, isLoading, hasError, retry } =
    useNetworkOptions(networkIds);

  const resolvedTitle =
    title ??
    intl.formatMessage({
      id: ETranslations.global_select_network,
    });
  const resolvedSearchPlaceholder =
    searchPlaceholder ??
    intl.formatMessage({
      id: ETranslations.form_search_network_placeholder,
    });
  const resolvedCancelButtonText =
    cancelButtonText ??
    intl.formatMessage({
      id: ETranslations.global_cancel,
    });
  const resolvedConfirmButtonText =
    confirmButtonText ??
    intl.formatMessage({
      id: ETranslations.global_confirm,
    });

  const networkOrderMap = useMemo(
    () => new Map(networkIds.map((networkId, index) => [networkId, index])),
    [networkIds],
  );

  const sortSelectedNetworkIds = useCallback(
    (nextSelectedNetworkIds: string[]) => {
      const uniqueNetworkIds = Array.from(new Set(nextSelectedNetworkIds));
      uniqueNetworkIds.sort(
        (a, b) => (networkOrderMap.get(a) ?? 0) - (networkOrderMap.get(b) ?? 0),
      );
      return uniqueNetworkIds;
    },
    [networkOrderMap],
  );

  const handleToggle = useCallback(
    (networkId: string) => {
      setSelectedNetworkIds((prev) => {
        if (prev.includes(networkId)) {
          return prev.filter((item) => item !== networkId);
        }

        return sortSelectedNetworkIds([...prev, networkId]);
      });
    },
    [sortSelectedNetworkIds],
  );

  const handleToggleAllVisible = useCallback(
    (visibleNetworkIds: string[]) => {
      setSelectedNetworkIds((prev) => {
        if (!visibleNetworkIds.length) {
          return prev;
        }

        const isAllVisibleSelected = visibleNetworkIds.every((networkId) =>
          prev.includes(networkId),
        );

        if (isAllVisibleSelected) {
          return prev.filter(
            (networkId) => !visibleNetworkIds.includes(networkId),
          );
        }

        return sortSelectedNetworkIds([...prev, ...visibleNetworkIds]);
      });
    },
    [sortSelectedNetworkIds],
  );

  const handleClose = useCallback((close: () => void) => {
    close();
  }, []);

  const handleRetry = useCallback(() => {
    void retry();
  }, [retry]);

  const handleConfirm = useCallback(
    (close: () => void) => {
      const nextSelectedNetworkIds = sortSelectedNetworkIds(selectedNetworkIds);
      const isSelectionChanged =
        nextSelectedNetworkIds.length !== initialSelectedNetworkIds.length ||
        nextSelectedNetworkIds.some(
          (networkId, index) => networkId !== initialSelectedNetworkIds[index],
        );

      if (isSelectionChanged) {
        onSelectedNetworkIdsChange?.(nextSelectedNetworkIds);
      }

      close();
    },
    [
      initialSelectedNetworkIds,
      onSelectedNetworkIdsChange,
      selectedNetworkIds,
      sortSelectedNetworkIds,
    ],
  );

  return (
    <Page scrollEnabled>
      <Page.Header
        title={resolvedTitle}
        headerSearchBarOptions={{
          placeholder: resolvedSearchPlaceholder,
          onSearchTextChange: setSearchText,
          searchBarInputValue: searchText,
        }}
      />
      <Page.Body bg="$bgApp">
        <MultiNetworkSelectorContent
          networks={networks}
          selectedNetworkIds={selectedNetworkIds}
          searchText={searchText}
          onToggleNetwork={handleToggle}
          onToggleAllVisible={handleToggleAllVisible}
          selectAllLabel={selectAllLabel}
          networkSubtitleMap={networkSubtitleMap}
          topAlert={topAlert}
          isLoading={isLoading}
          hasError={hasError}
          onRetry={handleRetry}
          emptyText={emptyText}
        />
      </Page.Body>
      <Page.Footer>
        <Page.FooterActions
          onCancel={handleClose}
          onConfirm={handleConfirm}
          onCancelText={resolvedCancelButtonText}
          onConfirmText={resolvedConfirmButtonText}
          confirmButtonProps={{
            disabled: selectedNetworkIds.length === 0 || isLoading || hasError,
          }}
        />
      </Page.Footer>
    </Page>
  );
}

export default function MultiNetworkSelectorPage({
  route,
}: IPageScreenProps<
  IChainSelectorParamList,
  EChainSelectorPages.MultiNetworkSelector
>) {
  return <MultiNetworkSelector {...route.params} />;
}
