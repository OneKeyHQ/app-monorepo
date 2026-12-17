import { forwardRef, memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IProtocolPositionProviderDisplayInfo } from '@onekeyhq/kit/src/components/DeFi/ProtocolPositionActionButton';
import type { IProtocolPositionActionSuccessParams } from '@onekeyhq/kit/src/components/DeFi/ProtocolPositionActionDialog';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useDeFiListProtocolMapAtom,
  useDeFiListSupportedActionsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/deFiList';
import {
  type ILocalizedProtocolCategoryGroup,
  buildLocalizedProtocolCategoryGroups,
  buildProtocolDisplayInfo,
} from '@onekeyhq/kit/src/utils/defiPositionUtils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';
import defiUtils from '@onekeyhq/shared/src/utils/defiUtils';
import type {
  IDeFiProtocol,
  IProtocolSummary,
} from '@onekeyhq/shared/types/defi';

import { ProtocolCard } from './ProtocolCard/ProtocolCard';
import { ProtocolRow } from './ProtocolRow';

import type { IProtocolCardHandle } from './ProtocolCard/types';

type IProtocolProps = {
  accountId?: string;
  indexedAccountId?: string;
  protocol: IDeFiProtocol;
  tableLayout?: boolean;
  isAllNetworks?: boolean;
  onActionSuccess?: (
    params: IProtocolPositionActionSuccessParams,
  ) => void | Promise<void>;
};

export type IProtocolHandle = IProtocolCardHandle;

const ProtocolListLayout = memo(
  ({
    protocol,
    protocolInfo,
    isAllNetworks,
    onPressProtocol,
  }: {
    protocol: IDeFiProtocol;
    protocolInfo?: IProtocolSummary;
    isAllNetworks?: boolean;
    onPressProtocol: () => void;
  }) => {
    return (
      <ProtocolRow
        protocol={protocol}
        protocolInfo={protocolInfo}
        isAllNetworks={isAllNetworks}
        onPress={onPressProtocol}
      />
    );
  },
);
ProtocolListLayout.displayName = 'ProtocolListLayout';

function useProtocolViewModel({
  protocol,
  accountId,
  indexedAccountId,
}: Pick<IProtocolProps, 'protocol' | 'accountId' | 'indexedAccountId'>) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const [settings] = useSettingsPersistAtom();
  const [{ protocolMap }] = useDeFiListProtocolMapAtom();
  const [{ supportedActions }] = useDeFiListSupportedActionsAtom();

  const protocolInfo =
    protocolMap[
      defiUtils.buildProtocolMapKey({
        protocol: protocol.protocol,
        networkId: protocol.networkId,
      })
    ];

  const currencySymbol = settings.currencyInfo.symbol;
  const translate = useCallback(
    (id: ETranslations) => intl.formatMessage({ id }),
    [intl],
  );
  const priceUnavailableLabel = intl.formatMessage({
    id: ETranslations.wallet_price_unavailable,
  });
  const partialPriceUnavailableLabel = intl.formatMessage({
    id: ETranslations.wallet_partial_price_unavailable,
  });
  const categoryGroups = useMemo<ILocalizedProtocolCategoryGroup[]>(
    () =>
      buildLocalizedProtocolCategoryGroups({
        protocol,
        translate,
      }),
    [protocol, translate],
  );
  // Position count drives the card bar's sub-label and is independent of the
  // category grouping; we still want the raw count of upstream positions, not
  // the merged row count.
  const positionsLength = protocol.positions.length;
  const protocolDisplayInfo = useMemo(
    () =>
      buildProtocolDisplayInfo({
        protocol,
        protocolInfo,
      }),
    [protocol, protocolInfo],
  );
  const providerDisplayInfo = useMemo<
    IProtocolPositionProviderDisplayInfo | undefined
  >(() => {
    if (!protocolInfo?.protocolName && !protocolInfo?.protocolLogo) {
      return undefined;
    }
    return {
      providerDisplayName: protocolInfo?.protocolName || undefined,
      providerLogoURI: protocolInfo?.protocolLogo || undefined,
    };
  }, [protocolInfo?.protocolLogo, protocolInfo?.protocolName]);
  const positionCountText = useMemo(
    () =>
      `${positionsLength} ${intl.formatMessage({
        id: ETranslations.earn_positions,
      })}`,
    [intl, positionsLength],
  );

  const onPressProtocol = useCallback(() => {
    navigation.pushModal(EModalRoutes.MainModal, {
      screen: EModalAssetDetailRoutes.DeFiProtocolDetails,
      params: {
        protocol,
        protocolInfo,
        accountId,
        indexedAccountId,
        // Hand the already-resolved actions to the detail page so its buttons
        // render on the first paint, together with the positions.
        supportedActions,
      },
    });
  }, [
    accountId,
    indexedAccountId,
    navigation,
    protocol,
    protocolInfo,
    supportedActions,
  ]);

  return {
    categoryGroups,
    currencySymbol,
    onPressProtocol,
    positionCountText,
    priceUnavailableLabel,
    partialPriceUnavailableLabel,
    providerDisplayInfo,
    protocolDisplayInfo,
    protocolInfo,
    supportedActions,
  };
}

const Protocol = forwardRef<IProtocolHandle, IProtocolProps>(
  (
    {
      accountId,
      indexedAccountId,
      protocol,
      tableLayout,
      isAllNetworks,
      onActionSuccess,
    }: IProtocolProps,
    forwardedRef,
  ) => {
    const viewModel = useProtocolViewModel({
      protocol,
      accountId,
      indexedAccountId,
    });
    if (!tableLayout) {
      // Small-screen list has no Accordion/anchor to drive. forwardedRef
      // is intentionally dropped; callers should only pass a ref on the
      // desktop branch (DeFiListBlock wires registerProtocol only when
      // tableLayout is true).
      return (
        <ProtocolListLayout
          protocol={protocol}
          protocolInfo={viewModel.protocolInfo}
          isAllNetworks={isAllNetworks}
          onPressProtocol={viewModel.onPressProtocol}
        />
      );
    }

    return (
      <ProtocolCard
        ref={forwardedRef}
        accountId={accountId}
        indexedAccountId={indexedAccountId}
        protocol={protocol}
        protocolDisplayInfo={viewModel.protocolDisplayInfo}
        providerDisplayInfo={viewModel.providerDisplayInfo}
        isAllNetworks={isAllNetworks}
        currencySymbol={viewModel.currencySymbol}
        positionCountText={viewModel.positionCountText}
        priceUnavailableLabel={viewModel.priceUnavailableLabel}
        partialPriceUnavailableLabel={viewModel.partialPriceUnavailableLabel}
        categoryGroups={viewModel.categoryGroups}
        supportedActions={viewModel.supportedActions}
        onActionSuccess={onActionSuccess}
      />
    );
  },
);
Protocol.displayName = 'Protocol';

export { Protocol };
