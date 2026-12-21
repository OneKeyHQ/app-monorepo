import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  Icon,
  NumberSizeableText,
  SizableText,
  Spinner,
  XStack,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useInAppNotificationAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { SwapTestIDs } from '../testIDs';
import {
  getSwapHistoryOrderKey,
  resolveSwapIncomingFunds,
  selectSwapIncomingOrders,
} from '../utils/swapMarketHistory';

import type {
  ISwapIncomingFunds,
  ISwapIncomingFundsPhase,
} from '../utils/swapMarketHistory';

const ARRIVED_VISIBLE_MS = 3000;

const PHASE_STYLE = {
  pending: { bg: '$bgCautionSubdued', color: '$textCaution' },
  arrived: { bg: '$bgSuccessSubdued', color: '$textSuccess' },
  failed: { bg: '$bgCriticalSubdued', color: '$textCritical' },
} as const satisfies Record<ISwapIncomingFundsPhase, object>;

function addKeys(prev: ReadonlySet<string>, keys: string[]) {
  return keys.every((key) => prev.has(key))
    ? prev
    : new Set([...prev, ...keys]);
}

export function useSwapStockIncomingFunds({
  token,
  receiverAddress,
}: {
  token: ISwapToken | undefined;
  // The account address the shown balance belongs to.
  receiverAddress: string | undefined;
}) {
  const [{ swapHistoryPendingList }] = useInAppNotificationAtom();
  const isFocused = useRouteIsFocusedWhenEnabled({ enabled: true });
  const networkId = token?.networkId;
  const contractAddress = token?.contractAddress;
  const orders = useMemo(
    () =>
      selectSwapIncomingOrders({
        swapHistoryPendingList,
        token: { networkId, contractAddress },
        receiverAddress,
      }),
    [contractAddress, networkId, receiverAddress, swapHistoryPendingList],
  );
  const [watchedKeys, setWatchedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const funds = useMemo(
    () => resolveSwapIncomingFunds({ orders, watchedKeys, dismissedKeys }),
    [dismissedKeys, orders, watchedKeys],
  );
  // Effects key on order ids: the pending list is replaced whenever any
  // order updates, which must not restart the arrival timer.
  const pendingKeys =
    funds?.phase === 'pending'
      ? funds.orders.map(getSwapHistoryOrderKey).join('|')
      : '';
  const arrivedKeys = funds?.arrivedKeys.join('|') ?? '';
  useEffect(() => {
    if (pendingKeys) {
      setWatchedKeys((prev) => addKeys(prev, pendingKeys.split('|')));
    }
  }, [pendingKeys]);
  // Opening shows the newest order's detail, so only that failure is seen.
  const onOpen = useCallback(() => {
    if (funds?.phase === 'failed') {
      const [latest] = funds.orders;
      setDismissedKeys((prev) =>
        addKeys(prev, [getSwapHistoryOrderKey(latest)]),
      );
    }
  }, [funds]);
  const [isAppVisible, setIsAppVisible] = useState(getCurrentVisibilityState);
  useEffect(() => {
    setIsAppVisible(getCurrentVisibilityState());
    // A desktop fullscreen toggle keeps the window focused.
    return onVisibilityStateChange(setIsAppVisible, {
      ignoreUnknownDesktopState: true,
    });
  }, []);
  // Each arrival gets its own window, which runs only while this screen is
  // in front and the app is visible, so funds landing under the top-up modal,
  // on another tab or in the background still get seen.
  const isSeen = isFocused && isAppVisible;
  const arrivalTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );
  useEffect(() => {
    const timers = arrivalTimersRef.current;
    const keys = new Set(isSeen && arrivedKeys ? arrivedKeys.split('|') : []);
    timers.forEach((timer, key) => {
      if (!keys.has(key)) {
        clearTimeout(timer);
        timers.delete(key);
      }
    });
    keys.forEach((key) => {
      if (!timers.has(key)) {
        timers.set(
          key,
          setTimeout(() => {
            timers.delete(key);
            setDismissedKeys((prev) => addKeys(prev, [key]));
          }, ARRIVED_VISIBLE_MS),
        );
      }
    });
  }, [arrivedKeys, isSeen]);
  useEffect(() => {
    const timers = arrivalTimersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);
  return { funds, onOpen };
}

// Funds still on their way to the shown balance (e.g. a cross-chain top-up),
// so the stale figure is explained. Tapping opens the Swap order detail.
export function SwapStockIncomingFunds({
  token,
  funds,
  onOpen,
  layout = 'pill',
}: {
  token: ISwapToken;
  funds: ISwapIncomingFunds;
  onOpen: () => void;
  layout?: 'pill' | 'row';
}) {
  const intl = useIntl();
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const { phase, orders, totalAmount } = funds;
  const [latest] = orders;
  const style = PHASE_STYLE[phase];
  const statusText = intl.formatMessage({
    id: {
      pending: ETranslations.swap_history_status_pending,
      arrived: ETranslations.buy_order_status_delivered__title,
      failed:
        latest.status === ESwapTxHistoryStatus.REFUNDED
          ? ETranslations.swap_history_detail_badge_refunded
          : ETranslations.swap_history_status_failed,
    }[phase],
  });
  const onPress = () => {
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapHistoryDetail,
      params: {
        txHistoryOrderId: latest.swapInfo.orderId,
        txHistoryList: orders,
      },
    });
    onOpen();
  };
  const isRow = layout === 'row';
  const amount = (
    <NumberSizeableText
      size={isRow ? '$bodyMdMedium' : '$bodySmMedium'}
      color={style.color}
      formatter="balance"
      formatterOptions={{
        tokenSymbol: token.symbol,
        showPlusMinusSigns: !isRow && phase !== 'failed',
      }}
    >
      {totalAmount}
    </NumberSizeableText>
  );
  const icon =
    phase === 'pending' ? (
      <Spinner size="small" color={style.color} />
    ) : (
      <Icon
        name={phase === 'arrived' ? 'CheckRadioSolid' : 'XCircleSolid'}
        size="$4"
        color={style.color}
      />
    );
  return (
    <XStack
      testID={SwapTestIDs.stockIncomingFunds}
      role="button"
      alignSelf={isRow ? 'stretch' : 'flex-end'}
      alignItems="center"
      minHeight={isRow ? 44 : undefined}
      gap={isRow ? '$2' : '$1'}
      px={isRow ? '$4' : '$2'}
      py={isRow ? '$3' : '$0.5'}
      borderRadius={isRow ? 0 : '$full'}
      bg={isRow ? '$bg' : style.bg}
      cursor="pointer"
      hoverStyle={{ opacity: 0.8 }}
      pressStyle={{ opacity: 0.6 }}
      onPress={onPress}
    >
      {isRow ? (
        <>
          <XStack w="$5" justifyContent="center">
            {icon}
          </XStack>
          <SizableText flex={1} size="$bodyMdMedium" color={style.color}>
            {intl.formatMessage({
              id: ETranslations.perp_account_action_transfer_in,
            })}{' '}
            {amount}
          </SizableText>
        </>
      ) : (
        <>
          {icon}
          {amount}
        </>
      )}
      <SizableText size="$bodySmMedium" color={style.color}>
        {statusText}
      </SizableText>
      {isRow || phase !== 'arrived' ? (
        <Icon
          name="ChevronRightSmallOutline"
          size="$4"
          color={isRow ? '$iconSubdued' : style.color}
        />
      ) : null}
    </XStack>
  );
}
