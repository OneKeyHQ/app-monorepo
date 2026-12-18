import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Divider,
  Page,
  Popover,
  Progress,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { AddressInfo } from '@onekeyhq/kit/src/components/AddressInfo';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { AssetItem } from '@onekeyhq/kit/src/views/AssetDetails/pages/HistoryDetails';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import {
  getSwapDisplayAmount,
  getSwapDisplayRate,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  clampLimitRateDecimals,
  formatBalance,
} from '@onekeyhq/shared/src/utils/numberUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { limitOrderEstimationFeePercent } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { IFetchLimitOrderRes } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapCancelLimitOrderSource,
  ESwapLimitOrderStatus,
  ESwapQuoteKind,
} from '@onekeyhq/shared/types/swap/types';
import { EDecodedTxDirection } from '@onekeyhq/shared/types/tx';

import {
  InfoItem,
  InfoItemGroup,
} from '../../../AssetDetails/pages/HistoryDetails/components/TxDetailsInfoItem';
import {
  getLimitOrderDefaultPriceReverse,
  getLimitOrderDisplayAmounts,
  getLimitOrderDisplayPrice,
} from '../../components/LimitOrderCard.utils';
import { useSwapBuildTx } from '../../hooks/useSwapBuiltTx';
import { useSwapLimitOrdersLocalDataVisibility } from '../../hooks/useSwapLocalDataVisibility';
import { buildLimitOrderTradeAgainParams } from '../../utils/swapHistoryTradeAgain';
import { resetSwapHistoryRecipient } from '../../utils/waitForSwapHistoryRecipientReset';
import LimitOrderCancelDialog from '../components/LimitOrderCancelDialog';
import { SwapProviderMirror } from '../SwapProviderMirror';

import { SwapHistoryFooter } from './SwapHistoryFooter';

import type { RouteProp } from '@react-navigation/core';

const LimitOrderDetailModal = () => {
  const navigation = useAppNavigation();
  const routeNavigation = useNavigation();
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.LimitOrderDetail>
    >();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const { orderId, orderItem } = route.params ?? {};
  const [cancelLoading, setCancelLoading] = useState(false);
  const [{ swapLimitOrders, swapLimitOrdersAccountIdKey }] =
    useInAppNotificationAtom();
  const { shouldShowSwapLimitOrders } = useSwapLimitOrdersLocalDataVisibility(
    swapLimitOrdersAccountIdKey,
  );
  const [orderItemState, setOrderItemState] = useState(orderItem);
  const tradeAgainPendingRef = useRef(false);
  const cancelTradeAgainResetRef = useRef<() => void>(undefined);
  useEffect(() => {
    const unsubscribe = routeNavigation.addListener('blur', () => {
      cancelTradeAgainResetRef.current?.();
    });
    return () => {
      unsubscribe();
      cancelTradeAgainResetRef.current?.();
    };
  }, [routeNavigation]);
  const limitOrderUpdate = useMemo(
    () =>
      shouldShowSwapLimitOrders
        ? swapLimitOrders?.find((item) => item.orderId === orderId)
        : undefined,
    [shouldShowSwapLimitOrders, swapLimitOrders, orderId],
  );
  const { gtMd } = useMedia();
  const intl = useIntl();
  const tradeAgainParams = useMemo(
    () =>
      shouldShowSwapLimitOrders
        ? buildLimitOrderTradeAgainParams(orderItemState)
        : undefined,
    [orderItemState, shouldShowSwapLimitOrders],
  );
  const latestTradeAgainParamsRef = useRef(tradeAgainParams);
  latestTradeAgainParamsRef.current = tradeAgainParams;
  const onTradeAgainFromSource = route.params?.onTradeAgain;
  const canTradeAgain = Boolean(
    tradeAgainParams &&
    onTradeAgainFromSource?.isAllowed(tradeAgainParams) !== false,
  );
  const onTradeAgain = useCallback(() => {
    if (
      !tradeAgainParams ||
      !orderItemState ||
      !canTradeAgain ||
      tradeAgainPendingRef.current
    )
      return;
    tradeAgainPendingRef.current = true;
    void (async () => {
      let navigated = false;
      try {
        defaultLogger.swap.swapHistoryTradeAgain.swapHistoryTradeAgainClick({
          status: orderItemState.status,
          swapType: 'limit',
          fromTokenSymbol: tradeAgainParams.importFromToken.symbol,
          fromNetworkId: tradeAgainParams.importFromToken.networkId,
          toTokenSymbol: tradeAgainParams.importToToken.symbol,
          toNetworkId: tradeAgainParams.importToToken.networkId,
          source: 'limitOrderDetail',
        });
        const reset = resetSwapHistoryRecipient(
          onTradeAgainFromSource?.storeName,
        );
        cancelTradeAgainResetRef.current = reset.cancel;
        const ready = await reset.promise;
        const latest = latestTradeAgainParamsRef.current;
        if (
          !ready ||
          !routeNavigation.isFocused() ||
          !latest ||
          onTradeAgainFromSource?.isAllowed(latest) === false
        )
          return;
        if (onTradeAgainFromSource?.handle(latest)) navigation.popStack();
        else if (!reset.scoped)
          navigation.replace(EModalSwapRoutes.SwapMainLand, latest);
        else return;
        navigated = true;
      } catch {
        if (routeNavigation.isFocused())
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
          });
      } finally {
        cancelTradeAgainResetRef.current = undefined;
        if (!navigated) tradeAgainPendingRef.current = false;
      }
    })();
  }, [
    canTradeAgain,
    intl,
    navigation,
    onTradeAgainFromSource,
    orderItemState,
    routeNavigation,
    tradeAgainParams,
  ]);
  useEffect(() => {
    if (!shouldShowSwapLimitOrders) {
      if (orderItemState) {
        setOrderItemState(undefined);
      }
      return;
    }
    if (
      limitOrderUpdate &&
      JSON.stringify(limitOrderUpdate) !== JSON.stringify(orderItemState)
    ) {
      setOrderItemState(limitOrderUpdate);
    }
  }, [limitOrderUpdate, orderItemState, shouldShowSwapLimitOrders]);

  const decimalsAmount = useMemo(
    () => ({
      fromAmount: new BigNumber(orderItemState?.fromAmount ?? '0').shiftedBy(
        -(orderItemState?.fromTokenInfo?.decimals ?? 0),
      ),
      toAmount: new BigNumber(orderItemState?.toAmount ?? '0').shiftedBy(
        -(orderItemState?.toTokenInfo?.decimals ?? 0),
      ),
      ...getLimitOrderDisplayAmounts({
        executedBuyAmount: orderItemState?.executedBuyAmount,
        executedSellAmount: orderItemState?.executedSellAmount,
        fromAmount: orderItemState?.fromAmount,
        fromTokenInfo: {
          decimals: orderItemState?.fromTokenInfo?.decimals ?? 0,
          balanceMultiplier: orderItemState?.fromTokenInfo?.balanceMultiplier,
        },
        toAmount: orderItemState?.toAmount,
        toTokenInfo: {
          decimals: orderItemState?.toTokenInfo?.decimals ?? 0,
          balanceMultiplier: orderItemState?.toTokenInfo?.balanceMultiplier,
        },
      }),
    }),
    [
      orderItemState?.executedBuyAmount,
      orderItemState?.executedSellAmount,
      orderItemState?.fromAmount,
      orderItemState?.fromTokenInfo?.decimals,
      orderItemState?.fromTokenInfo?.balanceMultiplier,
      orderItemState?.toAmount,
      orderItemState?.toTokenInfo?.decimals,
      orderItemState?.toTokenInfo?.balanceMultiplier,
    ],
  );

  const limitPriceReverse = getLimitOrderDefaultPriceReverse({
    fromSymbol: orderItemState?.fromTokenInfo?.symbol,
    toSymbol: orderItemState?.toTokenInfo?.symbol,
  });
  const limitPrice = useMemo(() => {
    const calculateLimitPrice = getLimitOrderDisplayPrice({
      fromAmount: decimalsAmount.fromAmount,
      toAmount: decimalsAmount.toAmount,
      fromTokenDecimals: orderItemState?.fromTokenInfo.decimals,
      toTokenDecimals: orderItemState?.toTokenInfo.decimals,
      reverse: limitPriceReverse,
      fromMultiplier: orderItemState?.fromTokenInfo.balanceMultiplier,
      toMultiplier: orderItemState?.toTokenInfo.balanceMultiplier,
    }).toFixed();
    const limitPriceFormat = formatBalance(calculateLimitPrice);
    return limitPriceFormat.formattedValue;
  }, [
    decimalsAmount.fromAmount,
    decimalsAmount.toAmount,
    limitPriceReverse,
    orderItemState?.fromTokenInfo.decimals,
    orderItemState?.fromTokenInfo.balanceMultiplier,
    orderItemState?.toTokenInfo.decimals,
    orderItemState?.toTokenInfo.balanceMultiplier,
  ]);

  const renderLimitOrderAssets = useCallback(() => {
    const fromAsset = {
      name: orderItemState?.fromTokenInfo.name ?? '',
      symbol: orderItemState?.fromTokenInfo.symbol ?? '',
      icon: orderItemState?.fromTokenInfo.logoURI ?? '',
      isNFT: false,
      isNative: !!orderItemState?.fromTokenInfo.isNative,
      price: orderItemState?.fromTokenInfo?.price ?? '0',
    };

    const toAsset = {
      name: orderItemState?.toTokenInfo.name ?? '',
      symbol: orderItemState?.toTokenInfo.symbol ?? '',
      icon: orderItemState?.toTokenInfo.logoURI ?? '',
      isNFT: false,
      isNative: !!orderItemState?.toTokenInfo.isNative,
      price: orderItemState?.toTokenInfo?.price ?? '0',
    };
    const fromAmount = decimalsAmount.displayFromAmount.toFixed();
    const toAmount = decimalsAmount.displayToAmount.toFixed();
    return (
      <>
        <AssetItem
          index={0}
          direction={EDecodedTxDirection.IN}
          asset={toAsset}
          isAllNetworks
          amount={toAmount}
          networkIcon={
            getPresetNetworks().find(
              (item) => item.id === orderItemState?.toTokenInfo?.networkId,
            )?.logoURI ?? ''
          }
          currencySymbol={settingsPersistAtom.currencyInfo.symbol}
        />
        <AssetItem
          index={1}
          direction={EDecodedTxDirection.OUT}
          asset={fromAsset}
          isAllNetworks
          amount={fromAmount}
          networkIcon={
            getPresetNetworks().find(
              (item) => item.id === orderItemState?.fromTokenInfo?.networkId,
            )?.logoURI ?? ''
          }
          currencySymbol={settingsPersistAtom.currencyInfo.symbol}
        />
      </>
    );
  }, [
    decimalsAmount.displayFromAmount,
    decimalsAmount.displayToAmount,
    orderItemState?.fromTokenInfo.isNative,
    orderItemState?.fromTokenInfo.logoURI,
    orderItemState?.fromTokenInfo.name,
    orderItemState?.fromTokenInfo?.networkId,
    orderItemState?.fromTokenInfo?.price,
    orderItemState?.fromTokenInfo.symbol,
    orderItemState?.toTokenInfo.isNative,
    orderItemState?.toTokenInfo.logoURI,
    orderItemState?.toTokenInfo.name,
    orderItemState?.toTokenInfo?.networkId,
    orderItemState?.toTokenInfo?.price,
    orderItemState?.toTokenInfo.symbol,
    settingsPersistAtom.currencyInfo.symbol,
  ]);
  const { cancelLimitOrder } = useSwapBuildTx();
  const runCancel = useCallback(
    async (item: IFetchLimitOrderRes) => {
      try {
        setCancelLoading(true);
        await cancelLimitOrder(item, ESwapCancelLimitOrderSource.DETAIL);
      } catch (error) {
        console.error(error);
      } finally {
        setCancelLoading(false);
      }
    },
    [cancelLimitOrder],
  );
  const onCancel = useCallback(
    async (item?: IFetchLimitOrderRes) => {
      if (!item) {
        return;
      }
      const dialog = Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.limit_cancel_order_title,
        }),
        description: intl.formatMessage(
          {
            id: ETranslations.limit_cancel_order_content,
          },
          {
            orderID: `${item.orderId.slice(0, 6)}...${item.orderId.slice(-4)}`,
          },
        ),
        renderContent: <LimitOrderCancelDialog item={item} />,
        onConfirm: async () => {
          await dialog.close();
          await runCancel(item);
        },
        showCancelButton: true,
        showConfirmButton: true,
      });
    },
    [intl, runCancel],
  );

  const renderLimitOrderStatus = useCallback(() => {
    if (!shouldShowSwapLimitOrders) {
      return null;
    }
    const { status } = orderItemState ?? {};
    let label = intl.formatMessage({
      id: ETranslations.Limit_order_status_open,
    });
    let color = '$textSuccess';
    if (status) {
      switch (status) {
        case ESwapLimitOrderStatus.CANCELLED:
          label = intl.formatMessage({
            id: ETranslations.Limit_order_status_cancelled,
          });
          color = '$textCritical';
          break;
        case ESwapLimitOrderStatus.FULFILLED:
          label = intl.formatMessage({
            id: ETranslations.Limit_order_status_filled,
          });
          color = '$textSuccess';
          break;
        case ESwapLimitOrderStatus.EXPIRED:
          label = intl.formatMessage({
            id: ETranslations.limit_order_expired,
          });
          color = '$textCaution';
          break;
        case ESwapLimitOrderStatus.PARTIALLY_FILLED:
          label = intl.formatMessage({
            id: ETranslations.Limit_order_history_status_partially_filled,
          });
          color = '$textSuccess';
          break;
        case ESwapLimitOrderStatus.PRESIGNATURE_PENDING:
          label = intl.formatMessage({
            id: ETranslations.Limit_order_status_open,
          });
          break;
        default:
          break;
      }
      return (
        <XStack gap="$4" alignItems="center">
          <SizableText size="$bodyMdMedium" color={color}>
            {label}
          </SizableText>
          {status === ESwapLimitOrderStatus.OPEN ? (
            <Button
              testID="swap-btn"
              variant="primary"
              size="small"
              onPress={() => {
                void onCancel(orderItemState);
              }}
              loading={cancelLoading}
            >
              {cancelLoading
                ? intl.formatMessage({
                    id: ETranslations.Limit_order_history_status_canceling,
                  })
                : intl.formatMessage({
                    id: ETranslations.Limit_order_history_status_cancel,
                  })}
            </Button>
          ) : null}
        </XStack>
      );
    }
    return null;
  }, [
    intl,
    orderItemState,
    cancelLoading,
    onCancel,
    shouldShowSwapLimitOrders,
  ]);

  const renderLimitOrderExpiry = useCallback(() => {
    const { createdAt, expiredAt } = orderItemState ?? {};
    const createdAtBN = new BigNumber(createdAt ?? '0');
    const expiryBN = new BigNumber(expiredAt ?? '0');
    const createdAtDate = new Date(createdAtBN.toNumber());
    const expiryDate = new Date(expiryBN.shiftedBy(3).toNumber());
    const createdAtTimeFormat = formatDate(createdAtDate);
    const expiryTimeFormat = formatDate(expiryDate);
    return (
      <YStack gap="$1">
        <SizableText size="$bodyMd" color="$textSubdued">
          {createdAtTimeFormat}
        </SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {expiryTimeFormat}
        </SizableText>
      </YStack>
    );
  }, [orderItemState]);

  const surplus = useMemo(() => {
    const {
      executedBuyAmount,
      toAmount,
      toTokenInfo,
      fromTokenInfo,
      executedSellAmount,
      fromAmount,
      kind,
    } = orderItemState ?? {};
    const fromAmountBN = new BigNumber(fromAmount ?? '0').shiftedBy(
      -(fromTokenInfo?.decimals ?? 0),
    );
    const executeSellAmountBN = new BigNumber(
      executedSellAmount ?? '0',
    ).shiftedBy(-(fromTokenInfo?.decimals ?? 0));
    const executedBuyAmountBN = new BigNumber(
      executedBuyAmount ?? '0',
    ).shiftedBy(-(toTokenInfo?.decimals ?? 0));
    if (executeSellAmountBN.isZero()) {
      return null;
    }
    const toAmountBN = new BigNumber(toAmount ?? '0').shiftedBy(
      -(toTokenInfo?.decimals ?? 0),
    );
    if (kind === ESwapQuoteKind.SELL) {
      const limitRate = toAmountBN.dividedBy(fromAmountBN);
      const limitRateBuyAmountBN = limitRate.multipliedBy(executeSellAmountBN);
      const surplusBN = executedBuyAmountBN.minus(limitRateBuyAmountBN);
      const surplusFormat = formatBalance(
        getSwapDisplayAmount(
          surplusBN.toFixed(),
          toTokenInfo?.balanceMultiplier,
        ) ?? '--',
      );
      if (surplusBN.gt(0)) {
        return surplusFormat.formattedValue;
      }
    } else if (kind === ESwapQuoteKind.BUY) {
      const limitRate = fromAmountBN.dividedBy(toAmountBN);
      const limitRateSellAmountBN = limitRate.multipliedBy(executedBuyAmountBN);
      const surplusBN = limitRateSellAmountBN.minus(executeSellAmountBN);
      const surplusFormat = formatBalance(
        getSwapDisplayAmount(
          surplusBN.toFixed(),
          fromTokenInfo?.balanceMultiplier,
        ) ?? '--',
      );
      if (surplusBN.gt(0)) {
        return surplusFormat.formattedValue;
      }
    }
    return null;
  }, [orderItemState]);

  const renderLimitOrderPrice = useCallback(() => {
    const fromSymbol = orderItemState?.fromTokenInfo?.symbol ?? '-';
    const toSymbol = orderItemState?.toTokenInfo?.symbol ?? '-';
    return (
      <SizableText size="$bodyMd" color="$textSubdued">
        {limitPriceReverse
          ? `1 ${toSymbol} = ${limitPrice ?? '-'} ${fromSymbol}`
          : `1 ${fromSymbol} = ${limitPrice ?? '-'} ${toSymbol}`}
      </SizableText>
    );
  }, [orderItemState, limitPrice, limitPriceReverse]);

  const renderFillsAt = useCallback(() => {
    const { totalFee, kind } = orderItemState ?? {};
    const { fullFeeAmount } = totalFee ?? {};
    if (!fullFeeAmount) {
      return null;
    }
    const feeAmountWithPercentBN = new BigNumber(
      fullFeeAmount ?? '0',
    ).multipliedBy(new BigNumber(limitOrderEstimationFeePercent));
    let estimationRunPrice;
    let difValuePercentLabel = '0%';
    const calculateLimitPrice = decimalsAmount.toAmount.dividedBy(
      decimalsAmount.fromAmount,
    );
    // Estimate the fee against the same raw rate before formatting either price.
    let rawRunPrice;
    if (kind === ESwapQuoteKind.SELL) {
      rawRunPrice = decimalsAmount.toAmount
        .plus(feeAmountWithPercentBN)
        .dividedBy(decimalsAmount.fromAmount);
    } else if (kind === ESwapQuoteKind.BUY) {
      rawRunPrice = decimalsAmount.toAmount.dividedBy(
        decimalsAmount.fromAmount.minus(feeAmountWithPercentBN),
      );
    }
    if (rawRunPrice) {
      estimationRunPrice = rawRunPrice;
      if (
        estimationRunPrice.isFinite() &&
        calculateLimitPrice.gt(0) &&
        calculateLimitPrice.isFinite()
      ) {
        const difValuePercent = estimationRunPrice
          .minus(calculateLimitPrice)
          .dividedBy(calculateLimitPrice)
          .multipliedBy(100)
          .toFixed(2);
        difValuePercentLabel = `${difValuePercent}%`;
      }
    }
    // A degenerate order (zero side / fee >= amount) yields a non-finite or
    // non-positive estimation — hide the row instead of rendering "Infinity".
    if (estimationRunPrice?.isFinite() && estimationRunPrice.gt(0)) {
      const displayRate = getSwapDisplayRate(
        estimationRunPrice.toFixed(),
        orderItemState?.fromTokenInfo.balanceMultiplier,
        orderItemState?.toTokenInfo.balanceMultiplier,
      );
      if (displayRate === undefined) return null;
      const estimationRunPriceFormat = formatBalance(
        clampLimitRateDecimals(
          new BigNumber(displayRate),
          orderItemState?.toTokenInfo.decimals,
        ).toFixed(),
      );
      return (
        <InfoItem
          renderContent={
            <>
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.limit_fill_at,
                })}
                renderTrigger={
                  <SizableText
                    size="$bodyMdMedium"
                    textDecorationLine="underline"
                    textDecorationStyle="dotted"
                    textDecorationColor="$textSubdued"
                    cursor="pointer"
                  >
                    {intl.formatMessage({
                      id: ETranslations.limit_fill_at,
                    })}
                  </SizableText>
                }
                renderContent={
                  <Stack p="$3">
                    <SizableText size="$bodyMd">
                      {intl.formatMessage({
                        id: ETranslations.limit_fill_at_popover,
                      })}
                    </SizableText>
                  </Stack>
                }
              />
              <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
                {`${estimationRunPriceFormat.formattedValue} ${
                  orderItemState?.toTokenInfo?.symbol ?? '-'
                } (${difValuePercentLabel})`}
              </SizableText>
            </>
          }
          compactAll
        />
      );
    }
    return null;
  }, [
    orderItemState,
    decimalsAmount.toAmount,
    decimalsAmount.fromAmount,
    intl,
  ]);

  const renderLimitOrderFilledStatus = useCallback(() => {
    const {
      fromAmount,
      toAmount,
      executedBuyAmount,
      executedSellAmount,
      fromTokenInfo,
      toTokenInfo,
      kind,
    } = orderItemState ?? {};
    const fromAmountBN = new BigNumber(fromAmount ?? '0').shiftedBy(
      -(fromTokenInfo?.decimals ?? 0),
    );
    const executedBuyAmountBN = new BigNumber(
      executedBuyAmount ?? '0',
    ).shiftedBy(-(toTokenInfo?.decimals ?? 0));
    const formattedExecutedBuyAmount = formatBalance(
      getSwapDisplayAmount(
        executedBuyAmountBN.toFixed(),
        toTokenInfo?.balanceMultiplier,
      ) ?? '--',
    );
    const executedSellAmountBN = new BigNumber(
      executedSellAmount ?? '0',
    ).shiftedBy(-(fromTokenInfo?.decimals ?? 0));
    const formattedExecutedSellAmount = formatBalance(
      getSwapDisplayAmount(
        executedSellAmountBN.toFixed(),
        fromTokenInfo?.balanceMultiplier,
      ) ?? '--',
    );
    let sellPercentage = '0';
    if (kind === ESwapQuoteKind.SELL) {
      sellPercentage = executedSellAmountBN
        .div(fromAmountBN)
        .multipliedBy(100)
        .toFixed(2);
    } else if (kind === ESwapQuoteKind.BUY) {
      const toAmountBN = new BigNumber(toAmount ?? '0').shiftedBy(
        -(toTokenInfo?.decimals ?? 0),
      );
      sellPercentage = executedBuyAmountBN
        .div(toAmountBN)
        .multipliedBy(100)
        .toFixed(2);
    }
    return (
      <YStack gap="$1" flex={1}>
        <XStack alignItems="center" gap="$2" flex={1}>
          <Progress
            h="$1"
            w={gtMd ? 200 : 250}
            progressColor="$neutral5"
            indicatorColor="$textSuccess"
            value={Number(sellPercentage)}
          />
          <SizableText size="$bodySm" color="$textSubdued">
            {`${sellPercentage}%`}
          </SizableText>
        </XStack>
        <SizableText size="$bodySm" color="$textSubdued" flex={1}>
          {intl.formatMessage(
            {
              id: ETranslations.limit_history_fill_sold,
            },
            {
              num1: formattedExecutedSellAmount.formattedValue,
              token1: fromTokenInfo?.symbol ?? '-',
              num2: formattedExecutedBuyAmount.formattedValue,
              token2: toTokenInfo?.symbol ?? '-',
            },
          )}
        </SizableText>
      </YStack>
    );
  }, [orderItemState, gtMd, intl]);

  const getPayAddressAccountInfos = usePromiseResult(
    async () => {
      if (!shouldShowSwapLimitOrders) {
        return undefined;
      }
      if (orderItemState?.networkId && orderItemState?.payAddress) {
        const res =
          await backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
            networkId: orderItemState.networkId,
            address: orderItemState.payAddress,
          });
        if (res.length > 0) {
          return res[0];
        }
      }
    },
    [
      orderItemState?.networkId,
      orderItemState?.payAddress,
      shouldShowSwapLimitOrders,
    ],
    {},
  );

  const getReceiveAddressAccountInfos = usePromiseResult(
    async () => {
      if (!shouldShowSwapLimitOrders) {
        return undefined;
      }
      if (orderItemState?.networkId && orderItemState?.receiveAddress) {
        const res =
          await backgroundApiProxy.serviceAccount.getAccountNameFromAddress({
            networkId: orderItemState.networkId,
            address: orderItemState.receiveAddress,
          });
        if (res.length > 0) {
          return res[0];
        }
      }
    },
    [
      orderItemState?.networkId,
      orderItemState?.receiveAddress,
      shouldShowSwapLimitOrders,
    ],
    {},
  );

  const renderLimitOrderDetails = useCallback(() => {
    if (!shouldShowSwapLimitOrders || !orderItemState) {
      return null;
    }
    return (
      <>
        <Stack>{renderLimitOrderAssets()}</Stack>
        <Stack>
          <InfoItemGroup>
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_order_status,
              })}
              renderContent={renderLimitOrderStatus()}
              compactAll
            />
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.Limit_order_history_created_expiry,
              })}
              renderContent={renderLimitOrderExpiry()}
              compactAll
            />
          </InfoItemGroup>
          <Divider mx="$5" />
          <InfoItemGroup
            flexDirection={gtMd ? 'row' : 'column'}
            flexWrap={gtMd ? 'wrap' : 'unset'}
          >
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.Limit_limit_price,
              })}
              renderContent={renderLimitOrderPrice()}
              compactAll
            />
            {renderFillsAt()}
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.Limit_order_history_filled,
              })}
              renderContent={renderLimitOrderFilledStatus()}
              compactAll
            />
            {surplus ? (
              <InfoItem
                disabledCopy
                label={intl.formatMessage({
                  id: ETranslations.swap_history_detail_surplus,
                })}
                compactAll
                renderContent={`${surplus} ${
                  orderItemState.kind === ESwapQuoteKind.SELL
                    ? orderItemState.toTokenInfo.symbol
                    : orderItemState.fromTokenInfo.symbol
                }`}
              />
            ) : null}
          </InfoItemGroup>
          <Divider mx="$5" />
          <InfoItemGroup>
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.Limit_order_history_order_id,
              })}
              renderContent={orderItemState.orderId}
              {...(orderItemState.orderSupportUrl
                ? {
                    openWithUrl: () =>
                      openUrlExternal(orderItemState.orderSupportUrl ?? ''),
                  }
                : {})}
              showCopy
            />
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_pay_address,
              })}
              renderContent={orderItemState.payAddress}
              description={
                <AddressInfo
                  address={orderItemState.payAddress}
                  networkId={orderItemState.networkId}
                  accountId={getPayAddressAccountInfos.result?.accountId}
                />
              }
              showCopy
            />
            <InfoItem
              label={intl.formatMessage({
                id: ETranslations.swap_history_detail_received_address,
              })}
              renderContent={orderItemState.receiveAddress}
              description={
                <AddressInfo
                  address={orderItemState.receiveAddress}
                  networkId={orderItemState.networkId}
                  accountId={getReceiveAddressAccountInfos.result?.accountId}
                />
              }
              showCopy
            />
          </InfoItemGroup>
        </Stack>
      </>
    );
  }, [
    orderItemState,
    renderLimitOrderAssets,
    intl,
    renderLimitOrderStatus,
    renderLimitOrderExpiry,
    gtMd,
    renderLimitOrderPrice,
    renderFillsAt,
    renderLimitOrderFilledStatus,
    surplus,
    getPayAddressAccountInfos.result?.accountId,
    getReceiveAddressAccountInfos.result?.accountId,
    shouldShowSwapLimitOrders,
  ]);

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.Limit_order_history_title,
        })}
      />
      <Page.Body>{renderLimitOrderDetails()}</Page.Body>
      <SwapHistoryFooter
        canTradeAgain={canTradeAgain}
        hasSupport
        onTradeAgain={onTradeAgain}
        onSupport={() => {
          void showIntercom();
        }}
      />
    </Page>
  );
};

const LimitOrderDetailModalWithProvider = () => {
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.LimitOrderDetail>
    >();
  const { storeName } = route.params;
  return (
    <SwapProviderMirror storeName={storeName}>
      <LimitOrderDetailModal />
    </SwapProviderMirror>
  );
};

export default function LimitOrderDetailModalWithAllProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
      }}
      enabledNum={[0, 1]}
    >
      <LimitOrderDetailModalWithProvider />
    </AccountSelectorProviderMirror>
  );
}
