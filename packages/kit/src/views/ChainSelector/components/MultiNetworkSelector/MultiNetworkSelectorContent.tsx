import type { ReactNode } from 'react';
import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Divider,
  Empty,
  Notice,
  SizableText,
  Spinner,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { useFuseSearch } from '../../hooks/useFuseSearch';

export type IMultiNetworkSelectorContentProps = {
  networks: IServerNetwork[];
  selectedNetworkIds: string[];
  searchText: string;
  onToggleNetwork: (networkId: string) => void;
  onToggleAllVisible: (visibleNetworkIds: string[]) => void;
  selectAllLabel?: string;
  networkSubtitleMap?: Record<string, string | undefined>;
  renderNetworkSubtitle?: (network: IServerNetwork) => ReactNode;
  renderNetworkBadge?: (network: IServerNetwork) => ReactNode;
  headerExtra?: ReactNode;
  headerActionLeft?: ReactNode;
  topAlert?: { title: string };
  isLoading?: boolean;
  hasError?: boolean;
  onRetry?: () => void;
  emptyText?: string;
  itemTestIdPrefix?: string;
};

export function MultiNetworkSelectorContent({
  networks,
  selectedNetworkIds,
  searchText,
  onToggleNetwork,
  onToggleAllVisible,
  selectAllLabel,
  networkSubtitleMap,
  renderNetworkSubtitle,
  renderNetworkBadge,
  headerExtra,
  headerActionLeft,
  topAlert,
  isLoading = false,
  hasError = false,
  onRetry,
  emptyText,
  itemTestIdPrefix = 'multi-network-selector',
}: IMultiNetworkSelectorContentProps) {
  const intl = useIntl();
  const fuseSearch = useFuseSearch(networks);

  const resolvedSelectAllLabel =
    selectAllLabel ??
    intl.formatMessage({
      id: ETranslations.global_select_all,
    });
  const resolvedEmptyText =
    emptyText ??
    intl.formatMessage({
      id: ETranslations.global_no_results,
    });

  const visibleNetworks = useMemo(() => {
    const keyword = searchText.trim();
    if (!keyword) {
      return networks;
    }
    return fuseSearch(keyword);
  }, [fuseSearch, networks, searchText]);

  const visibleNetworkIds = useMemo(
    () => visibleNetworks.map((network) => network.id),
    [visibleNetworks],
  );

  const selectedIdSet = useMemo(
    () => new Set(selectedNetworkIds),
    [selectedNetworkIds],
  );

  const selectedVisibleNetworkCount = useMemo(
    () => visibleNetworkIds.filter((id) => selectedIdSet.has(id)).length,
    [selectedIdSet, visibleNetworkIds],
  );

  const selectAllValue = useMemo(() => {
    if (!visibleNetworkIds.length || selectedVisibleNetworkCount === 0) {
      return false;
    }
    if (selectedVisibleNetworkCount === visibleNetworkIds.length) {
      return true;
    }
    return 'indeterminate' as const;
  }, [selectedVisibleNetworkCount, visibleNetworkIds.length]);

  const handleToggleAll = () => {
    onToggleAllVisible(visibleNetworkIds);
  };

  return (
    <Stack flex={1} px="$5">
      {isLoading ? (
        <Stack flex={1} alignItems="center" justifyContent="center" py="$8">
          <Spinner size="large" />
        </Stack>
      ) : null}
      {!isLoading && hasError ? (
        <Empty
          pt="$24"
          icon="ErrorOutline"
          title={intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          })}
          description={intl.formatMessage({
            id: ETranslations.global_an_error_occurred_desc,
          })}
          buttonProps={
            onRetry
              ? {
                  onPress: onRetry,
                  children: intl.formatMessage({
                    id: ETranslations.global_retry,
                  }),
                }
              : undefined
          }
        />
      ) : null}
      {!isLoading && !hasError ? (
        <Stack gap="$3">
          {topAlert ? <Notice type="info" title={topAlert.title} /> : null}
          {headerExtra ?? null}
          {visibleNetworks.length ? (
            <Stack>
              {headerActionLeft !== undefined ? (
                <XStack
                  py="$2"
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$2"
                >
                  {headerActionLeft}
                  <XStack
                    alignItems="center"
                    gap="$2"
                    cursor="pointer"
                    testID={`${itemTestIdPrefix}-select-all-item`}
                    onPress={handleToggleAll}
                  >
                    <SizableText size="$bodyMdMedium" color="$textSubdued">
                      {resolvedSelectAllLabel}
                    </SizableText>
                    <Checkbox
                      testID={`${itemTestIdPrefix}-select-all`}
                      value={selectAllValue}
                      accessibilityLabel={resolvedSelectAllLabel}
                      onChange={handleToggleAll}
                      shouldStopPropagation
                    />
                  </XStack>
                </XStack>
              ) : (
                <>
                  <ListItem
                    py="$2"
                    px="$3"
                    mx="$-3"
                    title={resolvedSelectAllLabel}
                    testID={`${itemTestIdPrefix}-select-all-item`}
                    onPress={handleToggleAll}
                  >
                    <Checkbox
                      testID={`${itemTestIdPrefix}-select-all`}
                      value={selectAllValue}
                      onChange={handleToggleAll}
                      shouldStopPropagation
                    />
                  </ListItem>

                  <Divider my="$3" />
                </>
              )}
              {visibleNetworks.map((network) => {
                const isSelected = selectedIdSet.has(network.id);
                const subtitle =
                  renderNetworkSubtitle?.(network) ??
                  networkSubtitleMap?.[network.id];

                return (
                  <ListItem
                    key={network.id}
                    py="$2"
                    px="$3"
                    mx="$-3"
                    renderAvatar={
                      <NetworkAvatarBase
                        logoURI={network.logoURI}
                        size="$8"
                        networkName={network.name}
                        isCustomNetwork={network.isCustomNetwork}
                        isAllNetworks={network.isAllNetworks}
                        allNetworksIconProps={{
                          color: '$iconActive',
                        }}
                      />
                    }
                    title={network.name}
                    subtitle={subtitle}
                    testID={`${itemTestIdPrefix}-item-${network.id}`}
                    onPress={() => onToggleNetwork(network.id)}
                  >
                    {renderNetworkBadge?.(network)}
                    <Checkbox
                      testID={`${itemTestIdPrefix}-checkbox-${network.id}`}
                      value={isSelected}
                      onChange={() => onToggleNetwork(network.id)}
                      shouldStopPropagation
                    />
                  </ListItem>
                );
              })}
            </Stack>
          ) : (
            <Stack py="$8" alignItems="center" justifyContent="center">
              <SizableText color="$textSubdued">
                {resolvedEmptyText}
              </SizableText>
            </Stack>
          )}
        </Stack>
      ) : null}
    </Stack>
  );
}
