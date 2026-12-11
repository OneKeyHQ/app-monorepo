import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type {
  EPageType,
  IPageNavigationProp,
  ISelectItem,
} from '@onekeyhq/components';
import { Icon, Select, SizableText, XStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import {
  useSwapActions,
  useSwapSelectFromTokenAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ITabSwapParamList } from '@onekeyhq/shared/src/routes';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapAddressInfo } from '../hooks/useSwapAccount';
import { getSwapAnalyticsCategoryFromSwapType } from '../utils/swapStockAnalytics';

interface ISwapOrderTypeSelectProps {
  pageType?: EPageType;
}

function SwapOrderTypeSelect({ pageType }: ISwapOrderTypeSelectProps) {
  const intl = useIntl();
  const navigation = useAppNavigation<IPageNavigationProp<ITabSwapParamList>>();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const { networkId } = useSwapAddressInfo(ESwapDirectionType.FROM);
  const { swapTypeSwitchAction } = useSwapActions().current;
  const { updateSelectedAccountNetwork } = useAccountSelectorActions().current;

  const currentOrderType =
    swapTypeSwitch === ESwapTabSwitchType.LIMIT
      ? ESwapTabSwitchType.LIMIT
      : ESwapTabSwitchType.SWAP;

  const marketLabel = intl.formatMessage({ id: ETranslations.Limit_market });
  const limitLabel = intl.formatMessage({ id: ETranslations.swap_page_limit });

  const items = useMemo<ISelectItem[]>(
    () => [
      { label: marketLabel, value: ESwapTabSwitchType.SWAP },
      { label: limitLabel, value: ESwapTabSwitchType.LIMIT },
    ],
    [limitLabel, marketLabel],
  );

  const handleOrderTypeChange = useCallback(
    async (value: string) => {
      const nextType =
        value === ESwapTabSwitchType.LIMIT
          ? ESwapTabSwitchType.LIMIT
          : ESwapTabSwitchType.SWAP;
      if (nextType === currentOrderType) {
        return;
      }

      defaultLogger.swap.tradeCategorySwitch.tradeCategorySwitch({
        fromCategory: getSwapAnalyticsCategoryFromSwapType(swapTypeSwitch),
        toCategory: getSwapAnalyticsCategoryFromSwapType(nextType),
      });

      if (pageType !== 'modal') {
        navigation.setParams({
          tab: nextType === ESwapTabSwitchType.LIMIT ? 'limit' : 'swap',
          swapPrefill: undefined,
        });
      }

      const settledFromToken = await swapTypeSwitchAction(
        nextType,
        fromToken?.networkId || networkId,
        { carryTargetToken: true },
      );
      const settledNetworkId = settledFromToken?.networkId;
      if (settledNetworkId && settledNetworkId !== networkId) {
        await updateSelectedAccountNetwork({
          num: 0,
          networkId: settledNetworkId,
          reason: 'swapTypeNetworkSync',
        });
      }
    },
    [
      currentOrderType,
      fromToken?.networkId,
      navigation,
      networkId,
      pageType,
      swapTypeSwitch,
      swapTypeSwitchAction,
      updateSelectedAccountNetwork,
    ],
  );

  const activeLabel =
    currentOrderType === ESwapTabSwitchType.LIMIT ? limitLabel : marketLabel;

  const renderTrigger = useCallback(
    () => (
      <XStack
        alignItems="center"
        gap="$1"
        userSelect="none"
        cursor="pointer"
        alignSelf="flex-start"
      >
        <SizableText size="$headingLg" numberOfLines={1}>
          {activeLabel}
        </SizableText>
        <Icon size="$5" color="$icon" name="ChevronDownSmallOutline" />
      </XStack>
    ),
    [activeLabel],
  );

  return (
    <Select
      testID="swap-order-type-select"
      placement="bottom-start"
      title={intl.formatMessage({ id: ETranslations.perp_trade_order_type })}
      items={items}
      value={currentOrderType}
      onChange={(value) => {
        void handleOrderTypeChange(value);
      }}
      renderTrigger={renderTrigger}
    />
  );
}

export default memo(SwapOrderTypeSelect);
