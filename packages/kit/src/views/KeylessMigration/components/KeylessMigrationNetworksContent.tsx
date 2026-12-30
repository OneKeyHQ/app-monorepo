import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Badge, Button, SizableText, Stack } from '@onekeyhq/components';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { MultiNetworkSelectorContent } from '@onekeyhq/kit/src/views/ChainSelector/components/MultiNetworkSelector/MultiNetworkSelectorContent';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IKeylessMigrationNetworkOption } from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';

export type IKeylessMigrationNetworksContentProps = {
  networks: IKeylessMigrationNetworkOption[];
  selectedIds: string[];
  searchKey: string;
  loading: boolean;
  onToggleNetwork: (networkId: string) => void;
  onToggleAllVisible: (visibleNetworkIds: string[]) => void;
  onResetToEnabled: () => void;
};

export function KeylessMigrationNetworksContent({
  networks,
  selectedIds,
  searchKey,
  loading,
  onToggleNetwork,
  onToggleAllVisible,
  onResetToEnabled,
}: IKeylessMigrationNetworksContentProps) {
  const intl = useIntl();
  const copy = useMemo(
    () => getKeylessMigrationCopy(intl.locale),
    [intl.locale],
  );

  const optionById = useMemo(
    () => new Map(networks.map((item) => [item.id, item])),
    [networks],
  );

  const serverNetworks = useMemo<IServerNetwork[]>(
    () =>
      networks.map(
        (item) =>
          ({
            id: item.id,
            name: item.name,
            shortname: item.shortName || item.name,
            symbol: item.shortName || item.name,
            impl: item.id.split('--')[0] || '',
            logoURI: item.logoURI ?? '',
          }) as IServerNetwork,
      ),
    [networks],
  );

  const defaultEnabledIds = useMemo(
    () =>
      networks.filter((item) => item.enabledByDefault).map((item) => item.id),
    [networks],
  );

  const renderNetworkSubtitle = useCallback(
    (network: IServerNetwork) => {
      const option = optionById.get(network.id);
      if (!option?.hasCachedBalance) return null;
      if (option.cachedFiatValue) {
        return (
          <Currency
            sourceCurrency={USD_CURRENCY_ID}
            formatter="value"
            size="$bodySm"
            color="$textSubdued"
          >
            {option.cachedFiatValue}
          </Currency>
        );
      }
      return (
        <SizableText size="$bodySm" color="$textSubdued">
          {copy.step4.cachedBalanceBadge}
        </SizableText>
      );
    },
    [copy.step4.cachedBalanceBadge, optionById],
  );

  const renderNetworkBadge = useCallback(
    (network: IServerNetwork) => {
      const option = optionById.get(network.id);
      if (!option?.enabledByDefault) return null;
      return (
        <Badge badgeSize="sm" badgeType="info">
          {intl.formatMessage({ id: ETranslations.global_enabled })}
        </Badge>
      );
    },
    [intl, optionById],
  );

  return (
    <MultiNetworkSelectorContent
      networks={serverNetworks}
      selectedNetworkIds={selectedIds}
      searchText={searchKey}
      onToggleNetwork={onToggleNetwork}
      onToggleAllVisible={onToggleAllVisible}
      renderNetworkSubtitle={renderNetworkSubtitle}
      renderNetworkBadge={renderNetworkBadge}
      isLoading={loading}
      emptyText={
        searchKey.trim()
          ? intl.formatMessage({ id: ETranslations.global_no_results })
          : copy.step4.emptyNetworks
      }
      itemTestIdPrefix="keyless-migration-network"
      headerActionLeft={
        defaultEnabledIds.length > 0 ? (
          <Button
            size="small"
            variant="secondary"
            testID="keyless-migration-networks-reset-enabled-btn"
            onPress={onResetToEnabled}
          >
            {copy.step4.selectEnabledOnly}
          </Button>
        ) : (
          <Stack />
        )
      }
    />
  );
}
