import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';
import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Dialog,
  Divider,
  Page,
  SizableText,
  Toast,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import type { StackNavigationProp } from '@onekeyhq/components/src/layouts/Navigation/StackNavigator';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import {
  useHyperliquidActions,
  usePerpsActiveOpenOrdersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsPositionSessionGuard } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  type EModalPerpRoutes,
  type IModalPerpParamList,
  type ISetTpslParams,
} from '@onekeyhq/shared/src/routes/perp';
import {
  calculateProfitLoss,
  formatHlSize,
  getValidPerpsPrice,
  parseDexCoin,
  validateSizeInput,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useEnsureTradingEnabled } from '../../hooks/useEnableTradingWithDepositFallback';
import { usePerpsAccountScopedPositionsState } from '../../hooks/usePerpsAccountScopedActivePositions';
import { useIsPerpsAccountSelectionResolved } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsMidPrice } from '../../hooks/usePerpsMidPrice';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { isPerpsAccountAddressMatched } from '../../utils/accountScopedData';
import {
  PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../PerpDialogLayout';
import { PerpKeyboardAwareDialogContent } from '../PerpKeyboardAwareDialogContent';
import { PerpsSlider } from '../PerpsSlider';
import { SimpleTpslPnl } from '../Simple/SimpleTpsl';
import { TradingGuardWrapper } from '../TradingGuardWrapper';
import { TpslInput } from '../TradingPanel/inputs/TpslInput';
import { TradingFormInput } from '../TradingPanel/inputs/TradingFormInput';

import {
  buildPositionTpslScopeKey,
  buildPositionTpslSubmission,
  captureInitialPositionTpslScopeKey,
  getPositionTpslScopeChangeErrorTitle,
  hasPositionTpslSubmission,
  selectPositionTpslOrders,
} from './utils/positionTpslSnapshot';

import type { RouteProp } from '@react-navigation/core';
import type { IntlShape } from 'react-intl';

export type { ISetTpslParams };

interface ISetTpslFormProps extends Omit<ISetTpslParams, 'isMobile'> {
  inPage?: boolean;
  editorRef: React.RefObject<ITpslEditor>;
  onClose: () => void;
}

interface IPendingConfirmation {
  dismissed?: boolean;
  wake?: () => void;
  closeWhenFocused?: () => void;
}

interface ITpslEditor {
  closing?: boolean;
  isFocused?: () => boolean;
  pending?: IPendingConfirmation;
}

function dismissEditor(editor: ITpslEditor) {
  editor.closing = true;
  if (editor.pending) {
    editor.pending.dismissed = true;
    editor.pending.wake?.();
  }
}

// The receipt and a cancelled swipe can arrive in either order. Never pop
// a covering route or unlock an already successful confirmation.
function finishConfirmation(editor: ITpslEditor) {
  const pending = editor.pending;
  if (
    !pending?.closeWhenFocused ||
    editor.closing ||
    editor.isFocused?.() === false
  )
    return;
  const close = pending.closeWhenFocused;
  pending.closeWhenFocused = undefined;
  close();
}

function getTriggerPriceErrors(
  { tpTriggerPx, slTriggerPx }: ReturnType<typeof buildPositionTpslSubmission>,
  midPrice: string | undefined,
  isLong: boolean,
  intl: IntlShape,
) {
  const mid = new BigNumber(midPrice || 0);
  function validatePrice(kind: 'tp' | 'sl', price?: string) {
    if (!price) return undefined;
    const trigger = new BigNumber(price);
    if (!trigger.isFinite() || !trigger.gt(0)) {
      return intl.formatMessage(
        { id: ETranslations.form_must_greater_then_value },
        { value: 0 },
      );
    }
    // A missing stream can be recovered for this position on confirmation.
    if (!mid.isFinite() || !mid.gt(0)) return undefined;
    const shouldBeAbove = (kind === 'tp') === isLong;
    if (shouldBeAbove ? trigger.lte(mid) : trigger.gte(mid)) {
      return intl.formatMessage(
        { id: ETranslations.perps_pro_order_trigger_price },
        {
          type: intl.formatMessage({
            id: kind === 'tp' ? ETranslations.perp_tp : ETranslations.perp_sl,
          }),
          dir: intl.formatMessage({
            id: shouldBeAbove
              ? ETranslations.perps_above
              : ETranslations.perps_below,
          }),
        },
      );
    }
    return undefined;
  }
  return {
    tp: validatePrice('tp', tpTriggerPx),
    sl: validatePrice('sl', slTriggerPx),
  };
}

function MarkPrice({ coin }: { coin: string }) {
  const { midFormattedByDecimals } = usePerpsMidPrice({
    coin,
    allowActiveAssetFallback: true,
  });
  return (
    <SizableText size="$bodyMdMedium">{midFormattedByDecimals}</SizableText>
  );
}

function CancelOrderButton({
  isSimple,
  label,
  onPress,
}: {
  isSimple: boolean;
  label: string;
  onPress?: () => void;
}) {
  return (
    <Button
      testID="perp-intl-btn"
      size="small"
      variant="secondary"
      ml="$2"
      minWidth={isSimple ? 68 : 56}
      height={isSimple ? 32 : 24}
      px="$2.5"
      onPress={onPress}
      flexShrink={0}
    >
      <SizableText
        size={isSimple ? '$bodyMdMedium' : '$bodySmMedium'}
        color="$text"
      >
        {label}
      </SizableText>
    </Button>
  );
}

function getOrderTriggerRelation(
  order: IPerpsFrontendOrder,
  kind: 'tp' | 'sl',
) {
  const condition = order.triggerCondition?.toLowerCase();
  if (condition?.includes('above')) return ETranslations.perp_tp_sl_above;
  if (condition?.includes('below')) return ETranslations.perp_tp_sl_below;

  // A sell TP or a buy SL triggers above the market.
  const isAbove = kind === 'tp' ? order.side === 'A' : order.side === 'B';
  return isAbove
    ? ETranslations.perp_tp_sl_above
    : ETranslations.perp_tp_sl_below;
}

interface IExistingTpslOrder {
  kind: 'tp' | 'sl';
  order: IPerpsFrontendOrder;
  position: IPerpsAssetPosition['position'];
}

function ProTpslPnl({ kind, order, position }: IExistingTpslOrder) {
  const intl = useIntl();
  const size = new BigNumber(position.szi || '0');
  const pnlValue = calculateProfitLoss({
    entryPrice: position.entryPx,
    exitPrice: order.triggerPx,
    amount: size.abs(),
    side: size.gt(0) ? 'long' : 'short',
  });
  const isNegative = pnlValue.startsWith('-');
  const formattedPnlValue = isNegative
    ? `-$${pnlValue.slice(1)}`
    : `$${pnlValue}`;

  return (
    <XStack alignItems="center" justifyContent="flex-end" gap="$1.5">
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({
          id:
            kind === 'tp'
              ? ETranslations.perp_tp_sl_profit
              : ETranslations.perp_tp_sl_loss,
        })}
      </SizableText>
      <SizableText
        size="$bodyMdMedium"
        color={isNegative ? '$red11' : '$green11'}
      >
        {formattedPnlValue}
      </SizableText>
    </XStack>
  );
}

function ExistingTpslOrderSummary({
  isSimple,
  kind,
  order,
  position,
  onCancel,
}: IExistingTpslOrder & {
  isSimple: boolean;
  onCancel: () => void;
}) {
  const intl = useIntl();
  return (
    <YStack gap="$1.5" py="$1">
      <XStack alignItems="center" justifyContent="space-between" gap="$3">
        <XStack alignItems="center" gap="$2" flex={1} minWidth={0}>
          <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
            {intl.formatMessage({ id: getOrderTriggerRelation(order, kind) })}
          </SizableText>
          <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
            {order.triggerPx}
          </SizableText>
        </XStack>
        <CancelOrderButton
          isSimple={isSimple}
          label={intl.formatMessage({
            id: ETranslations.perp_open_orders_cancel,
          })}
          onPress={onCancel}
        />
      </XStack>
      {isSimple ? (
        <SimpleTpslPnl order={order} position={position} />
      ) : (
        <ProTpslPnl kind={kind} order={order} position={position} />
      )}
    </YStack>
  );
}

const SetTpslForm = memo(
  ({
    tradingUiMode,
    expectedAccountAddress,
    coin,
    szDecimals,
    assetId,
    presetTriggerPrice,
    presetTpsl,
    inPage = false,
    editorRef,
    onClose = () => {},
  }: ISetTpslFormProps) => {
    const intl = useIntl();
    const isPositionSessionCurrent = usePerpsPositionSessionGuard();
    const isMounted = useIsMounted();
    const dialogButtonSize = usePerpDialogButtonSize();
    const hyperliquidActions = useHyperliquidActions();
    const ensureTradingEnabled = useEnsureTradingEnabled();
    const { mid: midPrice } = usePerpsMidPrice({
      coin,
      szDecimals,
      allowActiveAssetFallback: true,
    });
    const latestMidPriceRef = useRef(midPrice);
    latestMidPriceRef.current = midPrice;
    const hasMidPrice = Boolean(midPrice);
    useEffect(() => {
      if (hasMidPrice) editorRef.current.pending?.wake?.();
    }, [editorRef, hasMidPrice]);

    const { activePositions, accountAddress: positionsOwner } =
      usePerpsAccountScopedPositionsState();
    const [activeAccount] = usePerpsActiveAccountAtom();
    const selectionResolved = useIsPerpsAccountSelectionResolved();
    const [activeOpenOrders] = usePerpsActiveOpenOrdersAtom();
    const currentPosition = useMemo(() => {
      if (
        !isPositionSessionCurrent() ||
        !selectionResolved ||
        !isPerpsAccountAddressMatched({
          activeAccountAddress: expectedAccountAddress,
          dataAccountAddress: activeAccount.accountAddress,
        }) ||
        !isPerpsAccountAddressMatched({
          activeAccountAddress: expectedAccountAddress,
          dataAccountAddress: positionsOwner,
        })
      )
        return undefined;
      return activePositions.find((p) => p.position.coin === coin)?.position;
    }, [
      isPositionSessionCurrent,
      selectionResolved,
      expectedAccountAddress,
      activeAccount.accountAddress,
      positionsOwner,
      activePositions,
      coin,
    ]);

    useEffect(() => {
      if (!currentPosition || new BigNumber(currentPosition.szi || '0').eq(0)) {
        onClose();
      }
    }, [currentPosition, onClose]);

    const positionSize = useMemo(() => {
      if (!currentPosition) return new BigNumber(0);
      const size = new BigNumber(currentPosition.szi || '0').abs();
      return size;
    }, [currentPosition]);

    const isLongPosition = useMemo(() => {
      if (!currentPosition) return true;
      return new BigNumber(currentPosition.szi || '0').gte(0);
    }, [currentPosition]);

    const leverage = useMemo(() => {
      if (!currentPosition) return 1;
      if (currentPosition.leverage?.value) {
        return currentPosition.leverage.value;
      }
      const positionValue = new BigNumber(
        currentPosition.positionValue || '0',
      ).abs();
      const marginUsed = new BigNumber(currentPosition.marginUsed || '0');
      return marginUsed.gt(0) && positionValue.gt(0)
        ? Math.round(positionValue.dividedBy(marginUsed).toNumber())
        : 1;
    }, [currentPosition]);

    const currentScopeKey = useMemo(
      () =>
        buildPositionTpslScopeKey({
          accountAddress: activeAccount?.accountAddress,
          coin,
          positionSize: currentPosition?.szi ?? '',
          entryPrice: currentPosition?.entryPx ?? '',
          leverage,
        }),
      [
        activeAccount?.accountAddress,
        coin,
        currentPosition?.entryPx,
        currentPosition?.szi,
        leverage,
      ],
    );
    const initialScopeKeyRef = useRef('');
    initialScopeKeyRef.current = captureInitialPositionTpslScopeKey(
      initialScopeKeyRef.current,
      currentScopeKey,
    );
    const latestScopeKeyRef = useRef(currentScopeKey);
    latestScopeKeyRef.current = currentScopeKey;

    const scopedOpenOrders = useMemo(() => {
      if (
        !isPerpsAccountAddressMatched({
          activeAccountAddress: activeAccount?.accountAddress,
          dataAccountAddress: activeOpenOrders.accountAddress,
        })
      ) {
        return [];
      }
      return activeOpenOrders.openOrdersByCoin[coin] ?? [];
    }, [activeAccount?.accountAddress, activeOpenOrders, coin]);
    const currentTpslOrders = useMemo(
      () => selectPositionTpslOrders(scopedOpenOrders, coin),
      [coin, scopedOpenOrders],
    );
    const latestTpslOrdersRef = useRef(currentTpslOrders);
    latestTpslOrdersRef.current = currentTpslOrders;
    const { tpOrder, slOrder } = currentTpslOrders;

    const handleCancelOrder = useCallback(
      async (order: IPerpsFrontendOrder) => {
        const expectedSigner = hyperliquidActions.current.getOrderSigner();
        if (!expectedSigner) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.active_trading_account_changed__msg,
            }),
          });
          return;
        }
        try {
          await ensureTradingEnabled();
          const symbolMeta =
            await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
              coin: order.coin,
            });
          if (!symbolMeta) {
            console.warn(`Token info not found for coin: ${order.coin}`);
            return;
          }
          if (!isPositionSessionCurrent()) return;
          await hyperliquidActions.current.cancelOrder({
            expectedAccountAddress,
            expectedSigner,
            tradingUiMode,
            orders: [
              {
                assetId: symbolMeta.assetId,
                oid: order.oid,
              },
            ],
          });
        } catch (error) {
          console.error('SetTpslModal handleCancelOrder error:', error);
        }
      },
      [
        isPositionSessionCurrent,
        expectedAccountAddress,
        ensureTradingEnabled,
        hyperliquidActions,
        intl,
        tradingUiMode,
      ],
    );

    const entryPrice = useMemo(() => {
      return currentPosition?.entryPx || '0';
    }, [currentPosition]);

    const [formData, setFormData] = useState(() => ({
      tpPrice:
        presetTriggerPrice && presetTpsl === 'tp' ? presetTriggerPrice : '',
      slPrice:
        presetTriggerPrice && presetTpsl === 'sl' ? presetTriggerPrice : '',
      amount: '',
      percentage: 100,
      configureAmount: false,
    }));
    const { configureAmount } = formData;
    // The button can deliver a press on the next turn. Invalidate its draft
    // synchronously, including before the next render or the first await.
    const latestForm = useRef(formData);
    const updateForm = useCallback(
      (changes: Partial<typeof formData>) => {
        const current = latestForm.current;
        if (
          Object.entries(changes).every(
            ([key, value]) => current[key as keyof typeof current] === value,
          )
        )
          return;
        latestForm.current = { ...current, ...changes };
        setFormData(latestForm.current);
        // Let the trader reconfirm without waiting for the old quote.
        editorRef.current.pending?.wake?.();
      },
      [editorRef],
    );

    const [isSubmitting, setIsSubmitting] = useState(false);
    const displayName = useMemo(() => {
      if (!currentPosition) return '';
      const parsed = parseDexCoin(currentPosition.coin);
      return parsed.displayName || currentPosition.coin;
    }, [currentPosition]);

    const calculatedAmount = useMemo(() => {
      const percentage = Number.isNaN(formData.percentage)
        ? 0
        : formData.percentage;
      const amount = positionSize.multipliedBy(percentage).dividedBy(100);
      // Floor-truncate to szDecimals to match HL lot-size rule (no over-rounding).
      return formatHlSize(amount, szDecimals) || '0';
    }, [positionSize, formData.percentage, szDecimals]);

    const handlePercentageChange = useCallback(
      (percentage: number) => {
        const amount = positionSize.multipliedBy(percentage).dividedBy(100);
        updateForm({
          percentage,
          amount: formatHlSize(amount, szDecimals) || '0',
        });
      },
      [positionSize, szDecimals, updateForm],
    );

    const handleAmountChange = useCallback(
      (value: string) => {
        const processedValue = value.replace(/。/g, '.');
        if (processedValue === '' || processedValue === '.') {
          updateForm({ amount: processedValue, percentage: 0 });
          return;
        }

        let numericValue = new BigNumber(processedValue);
        if (numericValue.isNaN()) {
          return;
        }
        const exceedsPosition = numericValue.gt(positionSize);
        if (exceedsPosition) {
          numericValue = positionSize;
        }
        const percentage = positionSize.gt(0)
          ? numericValue.dividedBy(positionSize).multipliedBy(100).toNumber()
          : 0;

        updateForm({
          // The next keypad press builds on this text, including a trailing decimal.
          amount:
            platformEnv.isNative && !exceedsPosition
              ? processedValue
              : numericValue.toFixed(),
          percentage: Math.min(100, Math.max(0, percentage)),
        });
      },
      [positionSize, updateForm],
    );

    const draft = useMemo(
      () =>
        buildPositionTpslSubmission({
          orders: currentTpslOrders,
          tpTriggerPx: formData.tpPrice,
          slTriggerPx: formData.slPrice,
        }),
      [currentTpslOrders, formData.tpPrice, formData.slPrice],
    );
    const priceErrors = getTriggerPriceErrors(
      draft,
      midPrice,
      isLongPosition,
      intl,
    );
    const isValidForm =
      hasPositionTpslSubmission(draft) && !priceErrors.tp && !priceErrors.sl;

    const handleSubmit = useCallback(async () => {
      const editor = editorRef.current;
      if (
        editor.pending ||
        editor.closing ||
        !isMounted.current ||
        formData !== latestForm.current
      )
        return;
      const pending: IPendingConfirmation = {};
      editor.pending = pending;
      const isCurrent = () =>
        !pending.dismissed &&
        isMounted.current &&
        formData === latestForm.current &&
        isPositionSessionCurrent();
      try {
        setIsSubmitting(true);
        const midAtPress = latestMidPriceRef.current;
        const signerAtPress = hyperliquidActions.current.getOrderSigner();
        await ensureTradingEnabled();
        if (!isCurrent()) return;
        // A position can belong to a different market than the trading form.
        // Prefer a live quote that arrived while fetching its reference price.
        let referencePrice: string | undefined;
        const midAfterCheck = latestMidPriceRef.current;
        if (!midAfterCheck) {
          const request = backgroundApiProxy.serviceHyperliquid
            .getMarketOrderReferencePrice(coin)
            .catch(() => undefined)
            .then((price) => ({ price }));
          // A brief recovery can vanish before we resume. Keep listening for
          // the next live price while the same reference request is pending.
          let quote: { price: string | undefined } | undefined;
          do {
            const recovered = new Promise<undefined>((resolve) => {
              pending.wake = () => resolve(undefined);
            });
            quote = await Promise.race([recovered, request]);
            if (!isCurrent()) return;
          } while (!quote && !latestMidPriceRef.current);
          referencePrice = quote?.price;
        }
        // Recovery can finish during either await, even for the same address.
        if (!midAtPress || !midAfterCheck) {
          const signer = hyperliquidActions.current.getOrderSigner();
          if (
            !signerAtPress ||
            signer?.accountId !== signerAtPress.accountId ||
            signer.mode !== signerAtPress.mode
          ) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.active_trading_account_changed__msg,
              }),
            });
            return;
          }
        }
        const scopeChangeErrorTitle = getPositionTpslScopeChangeErrorTitle({
          initialScopeKey: initialScopeKeyRef.current,
          currentScopeKey: latestScopeKeyRef.current,
          errorTitle: intl.formatMessage({
            id: ETranslations.position_changed_review_submit_again__msg,
          }),
        });
        if (scopeChangeErrorTitle) {
          Toast.error({ title: scopeChangeErrorTitle });
          return;
        }
        const submission = buildPositionTpslSubmission({
          orders: { tpOrder, slOrder },
          latestOrders: latestTpslOrdersRef.current,
          tpTriggerPx: formData.tpPrice,
          slTriggerPx: formData.slPrice,
        });
        if (!hasPositionTpslSubmission(submission)) {
          onClose();
          return;
        }

        const tpslAmount = configureAmount
          ? formData.amount || calculatedAmount
          : '0';
        const tpslAmountBN = new BigNumber(tpslAmount);

        if (configureAmount) {
          if (!tpslAmountBN.isFinite() || tpslAmountBN.lte(0)) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_tp_sl_error_enter,
              }),
            });
            return;
          }

          if (tpslAmountBN.gt(positionSize)) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_tp_sl_error_amount,
              }),
            });
            return;
          }
        }

        const currentMid = getValidPerpsPrice(
          latestMidPriceRef.current ?? referencePrice,
        );
        if (!currentMid) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.wallet_price_unavailable,
            }),
          });
          return;
        }
        const errors = getTriggerPriceErrors(
          submission,
          currentMid,
          isLongPosition,
          intl,
        );
        const error = errors.tp ?? errors.sl;
        if (error) {
          Toast.error({ title: error });
          return;
        }

        await hyperliquidActions.current.setPositionTpsl({
          tradingUiMode,
          assetId,
          expectedAccountAddress,
          positionSize: tpslAmountBN.toFixed(),
          isBuy: isLongPosition,
          tpTriggerPx: submission.tpTriggerPx,
          slTriggerPx: submission.slTriggerPx,
        });
        if (!isMounted.current) return;
        pending.closeWhenFocused = onClose;
        finishConfirmation(editor);
      } catch (error) {
        console.error('SetTpslModal handleSubmit error:', error);
      } finally {
        if (!pending.closeWhenFocused) {
          editor.pending = undefined;
          if (isMounted.current) setIsSubmitting(false);
        }
      }
    }, [
      coin,
      editorRef,
      isMounted,
      isPositionSessionCurrent,
      tradingUiMode,
      configureAmount,
      formData,
      calculatedAmount,
      positionSize,
      assetId,
      isLongPosition,
      ensureTradingEnabled,
      hyperliquidActions,
      onClose,
      intl,
      expectedAccountAddress,
      tpOrder,
      slOrder,
    ]);

    // Early return if position doesn't exist to prevent accessing undefined properties
    if (!currentPosition) {
      return null;
    }

    const confirmButton = (
      <TradingGuardWrapper buttonSize={dialogButtonSize}>
        <Button
          testID="perp-processed-value-btn"
          size={dialogButtonSize}
          variant="primary"
          onPress={handleSubmit}
          disabled={!isValidForm || isSubmitting}
          loading={isSubmitting}
        >
          {intl.formatMessage({
            id: ETranslations.perp_confirm_order,
          })}
        </Button>
      </TradingGuardWrapper>
    );

    const renderForm = (actionPinned: boolean) => (
      <YStack flex={inPage ? undefined : 1}>
        <YStack
          flex={inPage ? undefined : 1}
          gap="$3"
          pb={platformEnv.isNative ? '$8' : '$4'}
        >
          <YStack gap="$3">
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_token_selector_asset,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">{displayName}</SizableText>
            </XStack>

            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_position_position_size,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">
                {positionSize.toFixed(szDecimals)} {displayName}
              </SizableText>
            </XStack>

            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_position_entry_price,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">{entryPrice}</SizableText>
            </XStack>

            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_order_mid_price_title,
                })}
              </SizableText>
              <MarkPrice coin={currentPosition.coin} />
            </XStack>
          </YStack>
          <Divider />
          {tpOrder ? (
            <ExistingTpslOrderSummary
              isSimple={tradingUiMode === 'simple'}
              kind="tp"
              order={tpOrder}
              position={currentPosition}
              onCancel={() => handleCancelOrder(tpOrder)}
            />
          ) : null}
          <TpslInput
            price={entryPrice}
            side={isLongPosition ? 'long' : 'short'}
            szDecimals={szDecimals}
            leverage={leverage}
            tpsl={{ tpPrice: formData.tpPrice, slPrice: formData.slPrice }}
            tpError={priceErrors.tp}
            slError={priceErrors.sl}
            onChange={updateForm}
            amount={
              configureAmount
                ? formData.amount || calculatedAmount
                : positionSize.toFixed(szDecimals)
            }
            ifOnDialog
            hiddenTp={!!tpOrder}
            hiddenSl={!!slOrder}
          />
          {slOrder ? (
            <ExistingTpslOrderSummary
              isSimple={tradingUiMode === 'simple'}
              kind="sl"
              order={slOrder}
              position={currentPosition}
              onCancel={() => handleCancelOrder(slOrder)}
            />
          ) : null}

          <YStack alignItems="flex-start" gap="$2" width="100%">
            <Checkbox
              testID="perp-checkbox"
              value={configureAmount}
              onChange={(checked) =>
                updateForm({ configureAmount: Boolean(checked) })
              }
              label={intl.formatMessage({
                id: ETranslations.perp_tp_sl_partial_position,
              })}
              labelProps={{
                fontSize: getFontSize('$bodyMd'),
                color: '$textSubdued',
              }}
              containerProps={{ alignItems: 'center', pt: '$0' }}
              width="$4"
              height="$4"
            />

            {configureAmount ? (
              <YStack width="100%" gap="$5">
                <YStack width="100%">
                  <TradingFormInput
                    label={intl.formatMessage({
                      id: ETranslations.dexmarket_details_history_amount,
                    })}
                    value={
                      formData.amount ||
                      (formData.percentage > 0 ? calculatedAmount : '')
                    }
                    onChange={handleAmountChange}
                    suffix={displayName}
                    validator={(value: string) => {
                      const processedValue = value.replace(/。/g, '.');
                      return validateSizeInput(processedValue, szDecimals);
                    }}
                    ifOnDialog
                  />
                </YStack>

                <YStack flex={1} width="100%">
                  <PerpsSlider
                    alignToInput={!inPage && tradingUiMode !== 'simple'}
                    value={formData.percentage}
                    onChange={handlePercentageChange}
                    max={100}
                    min={0}
                    segments={4}
                    snapTapToSegment
                    sliderHeight={4}
                    showBubble
                  />
                </YStack>
              </YStack>
            ) : null}
          </YStack>
        </YStack>
        {inPage ? (
          <Page.Footer>
            <YStack px="$4" py="$2">
              {confirmButton}
            </YStack>
          </Page.Footer>
        ) : (
          !actionPinned && confirmButton
        )}
      </YStack>
    );

    if (inPage) return renderForm(false);
    return (
      <PerpKeyboardAwareDialogContent
        keypadAction={tradingUiMode === 'simple' ? undefined : confirmButton}
      >
        {renderForm}
      </PerpKeyboardAwareDialogContent>
    );
  },
);

SetTpslForm.displayName = 'SetTpslForm';

function SetTpslModal() {
  const intl = useIntl();
  const route =
    useRoute<RouteProp<IModalPerpParamList, EModalPerpRoutes.MobileSetTpsl>>();

  const { coin, szDecimals, assetId, tradingUiMode, expectedAccountAddress } =
    route.params;
  const navigation = useNavigation<StackNavigationProp<IModalPerpParamList>>();
  const editorRef = useRef<ITpslEditor>({});
  useLayoutEffect(() => {
    const editor = editorRef.current;
    editor.isFocused = navigation.isFocused;
    const resume = () => {
      editor.closing = false;
      finishConfirmation(editor);
    };
    const unsubscribe = [
      navigation.addListener('focus', () => finishConfirmation(editor)),
      navigation.addListener('beforeRemove', (event) => {
        if (!event.defaultPrevented) dismissEditor(editor);
      }),
    ];
    // Swiping away a native modal can notify only its enclosing stacks
    // when another page is above this one. A covered route loses focus
    // before its transition, while a dismiss gesture starts in focus.
    let current: typeof navigation | undefined = navigation;
    while (current) {
      const stack: typeof navigation = current;
      unsubscribe.push(
        stack.addListener('transitionStart', ({ data }) => {
          if (!data.closing) resume();
          else if (stack.isFocused()) dismissEditor(editor);
        }),
        stack.addListener('gestureCancel', resume),
      );
      current = platformEnv.isNative
        ? stack.getParent<typeof navigation | undefined>()
        : undefined;
    }
    return () => unsubscribe.forEach((stop) => stop());
  }, [navigation]);
  const handleClose = useCallback(() => {
    navigation.goBack();
  }, [navigation]);
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpsProviderMirror>
        <Page
          scrollEnabled={!platformEnv.isNative}
          scrollProps={{ keyboardShouldPersistTaps: 'handled' }}
        >
          <Page.Header
            title={intl.formatMessage({
              id: ETranslations.perp_tp_sl_position,
            })}
          />
          <Page.Body
            px={platformEnv.isNative ? 0 : '$4'}
            flex={platformEnv.isNative ? 1 : 0}
          >
            <PerpKeyboardAwareDialogContent inPage>
              <SetTpslForm
                expectedAccountAddress={expectedAccountAddress}
                tradingUiMode={tradingUiMode}
                coin={coin}
                szDecimals={szDecimals}
                assetId={assetId}
                inPage
                editorRef={editorRef}
                onClose={handleClose}
              />
            </PerpKeyboardAwareDialogContent>
          </Page.Body>
        </Page>
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}

export default SetTpslModal;
export function showSetTpslDialog({
  tradingUiMode,
  coin,
  szDecimals,
  assetId,
  presetTriggerPrice,
  presetTpsl,
  expectedAccountAddress,
  intl,
}: ISetTpslParams & { intl: IntlShape }) {
  const editorRef: React.RefObject<ITpslEditor> = { current: {} };
  const dialogInstance = Dialog.show({
    onCloseStart: () => dismissEditor(editorRef.current),
    title: intl.formatMessage({
      id: ETranslations.perp_tp_sl_position,
    }),
    description: intl.formatMessage({
      id: ETranslations.perp_tp_sl_position_desc,
    }),
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <SetTpslForm
            expectedAccountAddress={expectedAccountAddress}
            tradingUiMode={tradingUiMode}
            coin={coin}
            szDecimals={szDecimals}
            assetId={assetId}
            presetTriggerPrice={presetTriggerPrice}
            presetTpsl={presetTpsl}
            editorRef={editorRef}
            onClose={() => {
              void dialogInstance.close();
            }}
          />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
    contentContainerProps: PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
    onClose: () => {
      void dialogInstance.close();
    },
  });

  return dialogInstance;
}
