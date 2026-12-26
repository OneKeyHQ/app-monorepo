// On the Trade page history and settings act on the whole page, so they are in its bar and not in the form as well; the
// chart stays by the form. The bar's buttons press the page's own ones, kept out of sight, so what they do, and trading
// again from the history, stay as they are. Everywhere else (a modal, Wallet's panel, a token page) they stay by the form.
import { useCallback, useMemo, useRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { SizableText } from '@onekeyhq/components';
import { Tool } from '@onekeyhq/components/src/desktop/parts';
import {
  InBar,
  useBarSlot,
} from '@onekeyhq/kit/src/components/DesktopFrame/BarSlot';
import { useSwapTypeSwitchAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  EJotaiContextStoreNames,
  useInAppNotificationAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { swapSlippageWillAheadMinValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapLimitOrdersLocalDataVisibility } from '../../hooks/useSwapLocalDataVisibility';
import { useSwapSlippagePercentageModeInfo } from '../../hooks/useSwapState';
import { SwapTestIDs } from '../../testIDs';
import {
  getSwapLimitOpenOrderCount,
  getSwapMarketPendingHistoryCount,
} from '../../utils/swapMarketHistory';

import SharedActions, {
  SwapStockHeaderRightActionContainer as SharedStockActions,
  // @ts-ignore The explicit extension reaches the shared file instead of this one.
} from './SwapHeaderRightActionContainer.tsx';

export { SwapSettingsHeaderButton } from './SwapHeaderRightActionContainer.tsx';

// How many orders are still under way, as the page's own history button counts them.
function useUnderWay(type: ESwapTabSwitchType) {
  const [
    { swapHistoryPendingList, swapLimitOrders, swapLimitOrdersAccountIdKey },
  ] = useInAppNotificationAtom();
  const { shouldShowSwapLocalData, shouldShowSwapLimitOrders } =
    useSwapLimitOrdersLocalDataVisibility(swapLimitOrdersAccountIdKey);
  return useMemo(() => {
    if (!shouldShowSwapLocalData || type === ESwapTabSwitchType.TWAP) return 0;
    let protocol = EProtocolOfExchange.SWAP;
    if (type === ESwapTabSwitchType.STOCK) protocol = EProtocolOfExchange.STOCK;
    if (type === ESwapTabSwitchType.LIMIT) protocol = EProtocolOfExchange.LIMIT;
    return (
      getSwapMarketPendingHistoryCount(swapHistoryPendingList, protocol) +
      (shouldShowSwapLimitOrders
        ? getSwapLimitOpenOrderCount(swapLimitOrders)
        : 0)
    );
  }, [
    shouldShowSwapLimitOrders,
    shouldShowSwapLocalData,
    swapHistoryPendingList,
    swapLimitOrders,
    type,
  ]);
}

function BarActions({
  stock,
  children,
}: {
  stock?: boolean;
  children: ReactNode;
}) {
  const intl = useIntl();
  const own = useRef<HTMLSpanElement>(null);
  const [switched] = useSwapTypeSwitchAtom();
  const type = stock ? ESwapTabSwitchType.STOCK : switched;
  const underWay = useUnderWay(type);
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  // A slippage of your own is said beside the settings, where it applies.
  const saysSlippage =
    slippageItem.key === ESwapSlippageSegmentKey.CUSTOM &&
    (stock ||
      ![
        ESwapTabSwitchType.LIMIT,
        ESwapTabSwitchType.TWAP,
        ESwapTabSwitchType.STOCK,
      ].includes(type));
  const press = useCallback(
    (testID: string) =>
      own.current
        ?.querySelector<HTMLElement>(`[data-testid="${testID}"]`)
        ?.click(),
    [],
  );
  return (
    <>
      <span ref={own} className="ws-in-bar">
        {children}
      </span>
      <InBar>
        <Tool
          glyph="history"
          label={intl.formatMessage({ id: ETranslations.global_history })}
          count={underWay}
          data-testid="desktop-swap-history"
          onClick={() =>
            press(
              stock ? 'swap-stock-history-button' : SwapTestIDs.historyButton,
            )
          }
        />
        <Tool
          glyph="settings"
          label={intl.formatMessage({ id: ETranslations.swap_page_settings })}
          value={
            saysSlippage ? (
              <SizableText
                size="$bodyMdMedium"
                color={
                  slippageItem.value > swapSlippageWillAheadMinValue
                    ? '$textCaution'
                    : '$text'
                }
              >
                {`${slippageItem.value}%`}
              </SizableText>
            ) : undefined
          }
          data-testid="desktop-swap-settings"
          onClick={() => press(SwapTestIDs.settingsButton)}
        />
      </InBar>
    </>
  );
}

export function SwapStockHeaderRightActionContainer(
  props: ComponentProps<typeof SharedStockActions>,
) {
  const inBar =
    Boolean(useBarSlot()) && props.storeName === EJotaiContextStoreNames.swap;
  const shared = <SharedStockActions {...props} />;
  return inBar ? <BarActions stock>{shared}</BarActions> : shared;
}

export default function SwapHeaderRightActionContainer(
  props: ComponentProps<typeof SharedActions>,
) {
  const inBar =
    Boolean(useBarSlot()) &&
    !props.pageType &&
    (props.storeName ?? EJotaiContextStoreNames.swap) ===
      EJotaiContextStoreNames.swap;
  const shared = <SharedActions {...props} />;
  return inBar ? <BarActions>{shared}</BarActions> : shared;
}
