import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BigNumber } from 'bignumber.js';
import { isNil } from 'lodash';
import { type IntlShape, useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Divider,
  Icon,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useHyperliquidActions,
  usePerpsAllMidsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  perpsActivePositionAtom,
  usePerpsPositionSessionGuard,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  getPerpsActiveAccountChangedMessage,
  getPerpsPositionOrAccountChangedMessage,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/config';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  perpsActiveAccountAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  calculateProfitLoss,
  formatHlSize,
  formatPriceToSignificantDigits,
  getValidPerpsPrice,
  parseDexCoin,
  validateSizeInput,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IWsWebData2 } from '@onekeyhq/shared/types/hyperliquid/sdk';
import type { IPerpsTradeAnalyticsContext } from '@onekeyhq/shared/types/hyperliquid/types';

import { useCoinOrderBookTop } from '../../hooks/useCoinOrderBookTop';
import { usePerpsAccountScopedPositionsState } from '../../hooks/usePerpsAccountScopedActivePositions';
import { useIsPerpsAccountSelectionResolved } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { getAggressiveLimitPriceWarning } from '../../utils/aggressiveLimitPrice';
import {
  PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../PerpDialogLayout';
import { PerpKeyboardAwareDialogContent } from '../PerpKeyboardAwareDialogContent';
import { PerpsSlider } from '../PerpsSlider';
import { TradingGuardWrapper } from '../TradingGuardWrapper';
import { PriceInput } from '../TradingPanel/inputs/PriceInput';
import { getSizeKeypadShortcuts } from '../TradingPanel/inputs/sizeKeypadShortcuts';
import { TradingFormInput } from '../TradingPanel/inputs/TradingFormInput';
import { AggressiveLimitPriceWarning } from '../TradingPanel/modals/AggressiveLimitPriceWarning';

import { getPositionDirection } from './utils/addPosition';

type IPosition =
  IWsWebData2['clearinghouseState']['assetPositions'][number]['position'];

type ICloseType = 'market' | 'limit';

interface IClosePositionFormData {
  type: ICloseType;
  amount: string | { percentage: number; positionSize: BigNumber };
  limitPrice: string;
}

interface IClosePositionParams extends IPerpsTradeAnalyticsContext {
  expectedAccountAddress: string;
  position: IPosition;
  type: ICloseType;
}

interface IClosePositionFormProps extends IClosePositionParams {
  onClose: () => void;
}

const ClosePositionForm = memo(
  ({
    position: openedPosition,
    type,
    onClose,
    tradingUiMode,
    expectedAccountAddress,
  }: IClosePositionFormProps) => {
    const intl = useIntl();
    const isPositionSessionCurrent = usePerpsPositionSessionGuard();
    const [activeAccount] = usePerpsActiveAccountAtom();
    const selectionResolved = useIsPerpsAccountSelectionResolved();
    const { accountAddress: positionsOwner, activePositions } =
      usePerpsAccountScopedPositionsState();
    const currentPosition = activePositions.find(
      (item) => item.position.coin === openedPosition.coin,
    )?.position;
    const openedDirection = getPositionDirection(openedPosition.szi);
    const positionMatches =
      isPositionSessionCurrent() &&
      selectionResolved &&
      activeAccount.accountAddress?.toLowerCase() ===
        expectedAccountAddress.toLowerCase() &&
      positionsOwner?.toLowerCase() === expectedAccountAddress.toLowerCase() &&
      currentPosition &&
      openedDirection !== null &&
      getPositionDirection(currentPosition.szi) === openedDirection;
    // Keep the opened side pinned. New edits use the live position without
    // rewriting a quantity the user has already entered.
    const position = positionMatches ? currentPosition : openedPosition;
    const dialogButtonSize = usePerpDialogButtonSize();
    const [allMids] = usePerpsAllMidsAtom();
    const hyperliquidActions = useHyperliquidActions();

    const { result: tokenInfo } = usePromiseResult(async () => {
      return backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
        coin: position.coin,
      });
    }, [position.coin]);
    const szDecimals = tokenInfo?.universe?.szDecimals ?? 2;
    const assetId = tokenInfo?.assetId;

    const atomMidPrice = useMemo(() => {
      return getValidPerpsPrice(allMids?.mids?.[position.coin]);
    }, [allMids?.mids, position.coin]);

    const tokenDisplayName = useMemo(() => {
      return parseDexCoin(position.coin).displayName;
    }, [position.coin]);

    const positionSize = useMemo(() => {
      const size = new BigNumber(position.szi || '0').abs();
      return size;
    }, [position.szi]);

    const positionMatchesRef = useRef(positionMatches);
    positionMatchesRef.current = positionMatches;

    const isLongPosition = openedDirection === 'long';

    const [formData, setFormData] = useState<IClosePositionFormData>({
      type,
      amount: positionSize.toFixed(),
      limitPrice: '',
    });

    const [userSetPrice, setUserSetPrice] = useState(false);
    const initPriceRef = useRef(false);
    const isMountedRef = useRef(true);

    const [referencePriceResolved, setReferencePriceResolved] = useState(false);
    // The main runtime only sees mids the WebSocket has already forwarded,
    // which lags by seconds on cold start, so the gate polls the same
    // background price source the submit uses instead of waiting on the atom.
    const { result: referencePrice } = usePromiseResult(
      async () => {
        if (atomMidPrice) {
          return atomMidPrice;
        }
        const price =
          await backgroundApiProxy.serviceHyperliquid.getMarketOrderReferencePrice(
            position.coin,
          );
        if (isMountedRef.current) {
          setReferencePriceResolved(true);
        }
        return price;
      },
      [atomMidPrice, position.coin],
      { pollingInterval: 2000, checkIsFocused: false },
    );
    const midPrice = atomMidPrice ?? getValidPerpsPrice(referencePrice);
    const isMarketPriceUnavailable = !midPrice && referencePriceResolved;
    const priceUnavailableToastShownRef = useRef(false);

    useEffect(() => {
      if (
        formData.type === 'market' &&
        isMarketPriceUnavailable &&
        !priceUnavailableToastShownRef.current
      ) {
        priceUnavailableToastShownRef.current = true;
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.wallet_price_unavailable,
          }),
        });
      }
    }, [formData.type, intl, isMarketPriceUnavailable]);

    useEffect(() => {
      if (!midPrice) return;

      if (!initPriceRef.current && !userSetPrice && isMountedRef.current) {
        setFormData((prev) => ({
          ...prev,
          limitPrice: formatPriceToSignificantDigits(midPrice),
        }));
        initPriceRef.current = true;
      }
    }, [midPrice, userSetPrice]);

    useEffect(() => {
      isMountedRef.current = true;
      return () => {
        isMountedRef.current = false;
      };
    }, []);

    const [isSubmitting, setIsSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const orderBookTop = useCoinOrderBookTop(position.coin);

    const aggressiveLimitPriceWarning = useMemo(
      () =>
        formData.type === 'limit'
          ? getAggressiveLimitPriceWarning({
              side: isLongPosition ? 'short' : 'long',
              limitPrice: formData.limitPrice,
              bestBid: orderBookTop.bestBid,
              bestAsk: orderBookTop.bestAsk,
            })
          : undefined,
      [
        formData.limitPrice,
        formData.type,
        isLongPosition,
        orderBookTop.bestAsk,
        orderBookTop.bestBid,
      ],
    );

    const closeAmount = useMemo(() => {
      const selected = formData.amount;
      if (typeof selected === 'string') return selected;
      // Apply lot precision to the position at selection, even if metadata
      // arrives after a position update. Never round up a partial lot.
      if (selected.percentage === 100) return selected.positionSize.toFixed();
      const size = selected.positionSize
        .multipliedBy(selected.percentage)
        .dividedBy(100);
      return formatHlSize(size, szDecimals) || '0';
    }, [formData.amount, szDecimals]);
    const amountBN = useMemo(
      () => new BigNumber(closeAmount || 0),
      [closeAmount],
    );
    // Manual input can predate the market's lot precision. Preserve the
    // typed value, but never send it for rounding to a different size.
    const isValidLot =
      amountBN.isFinite() &&
      amountBN.gt(0) &&
      (tokenInfo?.universe?.szDecimals === undefined ||
        (typeof formData.amount === 'string'
          ? validateSizeInput(closeAmount, szDecimals)
          : (amountBN.decimalPlaces() ?? 0) <= szDecimals));
    const isAmountValid = isValidLot && amountBN.lte(positionSize);
    const sliderPercentage = useMemo(() => {
      // Keep the chosen tick only for this position snapshot. Going back
      // to the same numeric size after a change must not revive the old tick.
      // An oversized amount has no valid percentage. Leave 100% selectable.
      const selected = formData.amount;
      if (
        typeof selected !== 'string' &&
        positionSize === selected.positionSize
      ) {
        return selected.percentage;
      }
      return isAmountValid
        ? amountBN.multipliedBy(100).dividedBy(positionSize).toNumber()
        : 0;
    }, [amountBN, formData.amount, isAmountValid, positionSize]);

    const handlePercentageChange = useCallback(
      (percentage: number) => {
        setFormData((prev) => ({
          ...prev,
          amount: { percentage, positionSize },
        }));
      },
      [positionSize],
    );

    const handleAmountChange = useCallback(
      (value: string) => {
        const processedValue = value.replace(/。/g, '.');

        const numericValue = new BigNumber(processedValue);
        if (
          processedValue !== '' &&
          processedValue !== '.' &&
          !numericValue.isFinite()
        ) {
          return;
        }
        setFormData((prev) => ({
          ...prev,
          amount:
            numericValue.gt(positionSize) &&
            validateSizeInput(processedValue, szDecimals)
              ? positionSize.toFixed()
              : processedValue,
        }));
      },
      [positionSize, szDecimals],
    );

    const handleLimitPriceChange = useCallback(
      (value: string) => {
        const processedValue = value.replace(/。/g, '.');
        setFormData((prev) => ({
          ...prev,
          limitPrice: processedValue,
        }));

        if (!userSetPrice) {
          setUserSetPrice(true);
        }
      },
      [userSetPrice],
    );

    const handleUseMid = useCallback(() => {
      const latestMidPrice = midPrice;
      if (latestMidPrice) {
        setFormData((prev) => ({
          ...prev,
          limitPrice: formatPriceToSignificantDigits(latestMidPrice),
        }));
        setUserSetPrice(false);
        initPriceRef.current = true;
      }
    }, [midPrice]);

    const handleTypeChange = useCallback((value: string) => {
      setFormData((prev) => ({
        ...prev,
        type: value as ICloseType,
      }));
    }, []);

    const handleSubmit = useCallback(async () => {
      // The disabled state lands one render late, so same-frame double taps
      // would otherwise send a second reduce-only order for the full size.
      if (submittingRef.current || !isPositionSessionCurrent()) {
        return;
      }
      submittingRef.current = true;
      let submitted = false;
      try {
        if (isNil(assetId) || Number.isNaN(assetId)) {
          return;
        }
        if (isMountedRef.current) {
          setIsSubmitting(true);
        }

        if (!isValidLot) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.perp_tp_sl_error_enter,
            }),
          });
          return;
        }

        const canCloseAmount = () => {
          if (!isMountedRef.current || !isPositionSessionCurrent())
            return false;
          // Account and position stores can update separately before React
          // rerenders, including while waiting for the market reference price.
          const expected = expectedAccountAddress.toLowerCase();
          const selected = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
          const latest = jotaiContextStore
            .getStore({ storeName: EJotaiContextStoreNames.perps })
            ?.get(perpsActivePositionAtom());
          const size = latest?.activePositions.find(
            (item) => item.position.coin === position.coin,
          )?.position.szi;
          if (
            positionMatchesRef.current &&
            selected.accountAddress?.toLowerCase() === expected &&
            latest?.accountAddress?.toLowerCase() === expected &&
            size &&
            getPositionDirection(size) === openedDirection &&
            new BigNumber(size).abs().gte(amountBN)
          )
            return true;
          Toast.error({ title: getPerpsPositionOrAccountChangedMessage() });
          return false;
        };
        if (!canCloseAmount()) return;
        const expectedSigner = hyperliquidActions.current.getOrderSigner();
        if (!expectedSigner) {
          Toast.error({ title: getPerpsActiveAccountChangedMessage() });
          return;
        }
        const context = {
          tradingUiMode,
          expectedAccountAddress,
          expectedSigner,
        };
        if (formData.type === 'market') {
          const latestMidPrice =
            await backgroundApiProxy.serviceHyperliquid.getMarketOrderReferencePrice(
              position.coin,
            );
          if (!canCloseAmount()) return;
          if (!latestMidPrice) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.wallet_price_unavailable,
              }),
            });
            return;
          }

          await hyperliquidActions.current.ordersClose(
            [
              {
                assetId,
                isBuy: isLongPosition,
                size: closeAmount,
                midPx: latestMidPrice,
              },
            ],
            context,
          );
        } else {
          const limitPriceBN = new BigNumber(formData.limitPrice || '0');
          if (!limitPriceBN.isFinite() || limitPriceBN.lte(0)) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.perp_simple_invalid_limit_price__msg,
              }),
            });
            return;
          }

          await hyperliquidActions.current.ordersClose(
            [
              {
                assetId,
                isBuy: isLongPosition,
                size: closeAmount,
                limitPx: formData.limitPrice,
              },
            ],
            context,
          );
        }

        hyperliquidActions.current.resetTradingForm();
        // The dialog stays mounted through its exit animation, so the guard
        // must stay armed after success or a tap there places a second order.
        submitted = true;
        if (isMountedRef.current) {
          onClose();
        }
      } finally {
        if (!submitted) {
          submittingRef.current = false;
          if (isMountedRef.current) {
            setIsSubmitting(false);
          }
        }
      }
    }, [
      isPositionSessionCurrent,
      tradingUiMode,
      expectedAccountAddress,
      intl,
      closeAmount,
      formData.type,
      formData.limitPrice,
      isValidLot,
      amountBN,
      assetId,
      position.coin,
      openedDirection,
      isLongPosition,
      hyperliquidActions,
      onClose,
    ]);
    const entryPrice = useMemo(() => {
      return position?.entryPx || '0';
    }, [position]);

    const estimatedProfit = useMemo(() => {
      const exitPrice =
        formData.type === 'market' ? midPrice : formData.limitPrice;
      if (!exitPrice || !position.entryPx) return '$0.00';

      if (!closeAmount) return '$0.00';

      return calculateProfitLoss({
        entryPrice: position.entryPx,
        exitPrice,
        amount: closeAmount,
        side: isLongPosition ? 'long' : 'short',
        formatOptions: {
          currency: '$',
          decimals: 2,
          showSign: false,
        },
      });
    }, [
      formData.type,
      midPrice,
      closeAmount,
      formData.limitPrice,
      position.entryPx,
      isLongPosition,
    ]);

    const isPriceValid = useMemo(() => {
      if (formData.type === 'market') {
        return Boolean(midPrice);
      }

      const limitPrice = new BigNumber(formData.limitPrice || '0');
      if (!limitPrice.isFinite() || limitPrice.isZero()) return false;

      const liquidationPrice = position.liquidationPx;
      if (liquidationPrice) {
        if (
          (!isLongPosition && limitPrice.gt(liquidationPrice)) ||
          (isLongPosition && limitPrice.lt(liquidationPrice))
        ) {
          return false;
        }
      }

      return limitPrice.gt(0);
    }, [
      formData.type,
      formData.limitPrice,
      midPrice,
      isLongPosition,
      position.liquidationPx,
    ]);

    const isFormValid = useMemo(() => {
      return isAmountValid && isPriceValid;
    }, [isAmountValid, isPriceValid]);

    useEffect(() => {
      if (!positionMatches) onClose();
    }, [positionMatches, onClose]);

    if (!positionMatches) return null;

    const confirmButton = (
      <TradingGuardWrapper buttonSize={dialogButtonSize}>
        <Button
          testID="perp-processed-value-btn"
          size={dialogButtonSize}
          variant="primary"
          onPress={handleSubmit}
          disabled={!isFormValid || isSubmitting}
          loading={
            isSubmitting ||
            (formData.type === 'market' &&
              !isPriceValid &&
              !isMarketPriceUnavailable)
          }
        >
          {intl.formatMessage({
            id: ETranslations.perp_confirm_order,
          })}
        </Button>
      </TradingGuardWrapper>
    );

    const renderForm = (actionPinned: boolean) => (
      <YStack gap="$4">
        {aggressiveLimitPriceWarning ? (
          <AggressiveLimitPriceWarning warning={aggressiveLimitPriceWarning} />
        ) : null}

        <YStack gap="$3">
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_token_selector_asset,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">{tokenDisplayName}</SizableText>
          </XStack>

          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_position_position_size,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {positionSize.toNumber()} {tokenDisplayName}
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

          {/* <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_position_mark_price,
              })}
            </SizableText>
            <MarkPrice coin={position.coin} />
          </XStack> */}

          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.perp_trade_order_type,
              })}
            </SizableText>
            <XStack
              alignItems="center"
              onPress={() =>
                handleTypeChange(formData.type === 'limit' ? 'market' : 'limit')
              }
              gap="$1"
              cursor="default"
            >
              <SizableText size="$bodyMdMedium">
                {formData.type === 'limit'
                  ? intl.formatMessage({
                      id: ETranslations.perp_trade_limit,
                    })
                  : intl.formatMessage({
                      id: ETranslations.perp_trade_market,
                    })}
              </SizableText>
              <Icon
                name="RepeatOutline"
                size="$3.5"
                color="$text"
                fontWeight="600"
              />
            </XStack>
          </XStack>
        </YStack>
        <Divider />
        {formData.type === 'limit' ? (
          <PriceInput
            label={intl.formatMessage({
              id: ETranslations.perp_trade_limit_pirce,
            })}
            value={formData.limitPrice}
            onChange={handleLimitPriceChange}
            onUseMidPrice={handleUseMid}
            midPriceDisabled={!midPrice}
            szDecimals={szDecimals}
            ifOnDialog
          />
        ) : null}

        <TradingFormInput
          label={intl.formatMessage({
            id: ETranslations.dexmarket_details_history_amount,
          })}
          value={closeAmount}
          onChange={handleAmountChange}
          keypadShortcuts={
            tradingUiMode === 'simple'
              ? undefined
              : getSizeKeypadShortcuts({
                  intl,
                  maxAmount: positionSize,
                  decimals: tokenInfo?.universe?.szDecimals,
                  onAmountChange: handleAmountChange,
                  onPercent: handlePercentageChange,
                })
          }
          suffix={tokenDisplayName}
          validator={(value: string) => {
            const processedValue = value.replace(/。/g, '.');
            // Late precision can invalidate several typed digits. Allow
            // backspacing through them without accepting new invalid input.
            return (
              validateSizeInput(processedValue, szDecimals) ||
              (processedValue.length < closeAmount.length &&
                closeAmount.startsWith(processedValue) &&
                !validateSizeInput(closeAmount, szDecimals))
            );
          }}
          ifOnDialog
        />

        <PerpsSlider
          alignToInput={tradingUiMode !== 'simple'}
          value={sliderPercentage}
          onChange={handlePercentageChange}
          max={100}
          min={0}
          segments={4}
          snapTapToSegment
          sliderHeight={4}
          showBubble
        />

        <XStack justifyContent="space-between" gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_tp_sl_profit,
            })}
          </SizableText>
          <SizableText
            size="$bodyMdMedium"
            color={estimatedProfit.startsWith('-') ? '$red11' : '$green11'}
          >
            {estimatedProfit}
          </SizableText>
        </XStack>
        {actionPinned ? null : (
          <YStack pt={platformEnv.isNative ? '$4' : 0}>{confirmButton}</YStack>
        )}
      </YStack>
    );

    return (
      <PerpKeyboardAwareDialogContent
        keypadAction={tradingUiMode === 'simple' ? undefined : confirmButton}
      >
        {renderForm}
      </PerpKeyboardAwareDialogContent>
    );
  },
);

ClosePositionForm.displayName = 'ClosePositionForm';

// Dialog.show mounts its portal asynchronously, so isExist() reports false
// during the first frames; the grace window covers same-frame double taps.
const CLOSE_DIALOG_MOUNT_GRACE_MS = 1000;
let activeCloseDialog: IDialogInstance | undefined;
let activeCloseDialogShownAt = 0;

export function showClosePositionDialog({
  tradingUiMode,
  expectedAccountAddress,
  position,
  type,
  intl,
}: IClosePositionParams & { intl: IntlShape }) {
  // Rapid taps would stack dialogs, each holding its own position snapshot,
  // so only one close dialog is kept alive at a time.
  if (
    activeCloseDialog &&
    (activeCloseDialog.isExist() ||
      Date.now() - activeCloseDialogShownAt < CLOSE_DIALOG_MOUNT_GRACE_MS)
  ) {
    return activeCloseDialog;
  }
  const dialogInstance = Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.perp_close_position_title,
    }),
    disableDrag: true,
    onClose: () => {
      if (activeCloseDialog === dialogInstance) {
        activeCloseDialog = undefined;
      }
    },
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <ClosePositionForm
            tradingUiMode={tradingUiMode}
            expectedAccountAddress={expectedAccountAddress}
            position={position}
            type={type}
            onClose={() => dialogInstance.close()}
          />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
    contentContainerProps: PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
  });
  activeCloseDialog = dialogInstance;
  activeCloseDialogShownAt = Date.now();

  return dialogInstance;
}
