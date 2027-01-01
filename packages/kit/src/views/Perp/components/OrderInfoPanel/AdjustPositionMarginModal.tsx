import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { ISelectItem, useInPageDialog } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Icon,
  Select,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsPositionSessionGuard } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsActiveAccountAtom,
  usePerpsComputedAccountValueAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getValidPriceDecimals,
  parseDexCoin,
  validateSizeInput,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsTradeAnalyticsContext } from '@onekeyhq/shared/types/hyperliquid/types';

import { usePerpsAccountScopedPositionsState } from '../../hooks/usePerpsAccountScopedActivePositions';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import {
  PERP_KEYBOARD_AWARE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../PerpDialogLayout';
import { PerpKeyboardAwareDialogContent } from '../PerpKeyboardAwareDialogContent';
import { TradingGuardWrapper } from '../TradingGuardWrapper';
import { getSizeKeypadShortcuts } from '../TradingPanel/inputs/sizeKeypadShortcuts';
import { TradingFormInput } from '../TradingPanel/inputs/TradingFormInput';

import type { IntlShape } from 'react-intl';

export interface IAdjustPositionMarginParams extends IPerpsTradeAnalyticsContext {
  coin: string;
  expectedAccountAddress: string;
}

interface IAdjustPositionMarginFormProps extends IAdjustPositionMarginParams {
  onClose: () => void;
}

type IMarginAction = 'add' | 'remove';

const AdjustPositionMarginForm = memo(
  ({
    coin,
    expectedAccountAddress,
    tradingUiMode,
    onClose = () => {},
  }: IAdjustPositionMarginFormProps) => {
    const intl = useIntl();
    const isPositionSessionCurrent = usePerpsPositionSessionGuard();
    const dialogButtonSize = usePerpDialogButtonSize();
    const hyperliquidActions = useHyperliquidActions();
    const { activePositions, accountAddress: positionsOwner } =
      usePerpsAccountScopedPositionsState();
    const [activeAccount] = usePerpsActiveAccountAtom();
    const [computedValue] = usePerpsComputedAccountValueAtom();

    const currentPosition = useMemo(() => {
      if (
        !isPositionSessionCurrent() ||
        activeAccount?.accountAddress?.toLowerCase() !==
          expectedAccountAddress.toLowerCase() ||
        positionsOwner?.toLowerCase() !== expectedAccountAddress.toLowerCase()
      ) {
        return undefined;
      }
      return activePositions.find((p) => p.position.coin === coin)?.position;
    }, [
      isPositionSessionCurrent,
      activeAccount?.accountAddress,
      activePositions,
      positionsOwner,
      coin,
      expectedAccountAddress,
    ]);

    const [assetId, setAssetId] = useState<number | null>(null);

    useEffect(() => {
      void (async () => {
        const meta = await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
          coin,
        });
        if (meta) {
          setAssetId(meta.assetId);
        }
      })();
    }, [coin]);

    useEffect(() => {
      if (!currentPosition || new BigNumber(currentPosition.szi || '0').eq(0)) {
        onClose();
      }
    }, [currentPosition, onClose]);

    useEffect(() => {
      if (currentPosition?.leverage?.type !== 'isolated') {
        onClose();
      }
    }, [currentPosition?.leverage?.type, onClose]);

    const [action, setAction] = useState<IMarginAction>('add');
    const [amount, setAmount] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const displayName = useMemo(
      () => parseDexCoin(currentPosition?.coin || '').displayName || coin,
      [coin, currentPosition?.coin],
    );

    const currentMarginUsed = useMemo(() => {
      if (!currentPosition) return new BigNumber(0);
      return new BigNumber(currentPosition.marginUsed || '0');
    }, [currentPosition]);

    const availableBalance = useMemo(() => {
      return new BigNumber(computedValue?.withdrawable || '0');
    }, [computedValue?.withdrawable]);

    const positionValue = useMemo(() => {
      if (!currentPosition) return new BigNumber(0);
      return new BigNumber(currentPosition.positionValue || '0').abs();
    }, [currentPosition]);

    const decimals = useMemo(
      () => getValidPriceDecimals(currentPosition?.entryPx || '0'),
      [currentPosition?.entryPx],
    );
    const liquidationPrice = useMemo(() => {
      const liquidationPriceBN = new BigNumber(
        currentPosition?.liquidationPx || '0',
      );
      const liquidationPriceFormatted = liquidationPriceBN.isZero()
        ? 'N/A'
        : liquidationPriceBN.toFixed(decimals);
      return liquidationPriceFormatted;
    }, [decimals, currentPosition?.liquidationPx]);

    const leverage = useMemo(() => {
      return currentPosition?.leverage?.value || 1;
    }, [currentPosition?.leverage?.value]);

    const minimumMarginRequired = useMemo(() => {
      const initialMarginRequired = positionValue.dividedBy(leverage);
      return BigNumber.max(initialMarginRequired, positionValue.dividedBy(10));
    }, [positionValue, leverage]);

    const maxAdd = useMemo(() => {
      return availableBalance;
    }, [availableBalance]);

    const maxRemove = useMemo(() => {
      const removable = currentMarginUsed.minus(minimumMarginRequired);
      return BigNumber.max(removable, 0);
    }, [currentMarginUsed, minimumMarginRequired]);

    const selectItems = useMemo((): ISelectItem[] => {
      return [
        {
          label: intl.formatMessage({
            id: ETranslations.global_add,
          }),
          value: 'add',
        },
        {
          label: intl.formatMessage({
            id: ETranslations.global_remove,
          }),
          value: 'remove',
        },
      ];
    }, [intl]);

    const handleActionChange = useCallback((newAction: string) => {
      setAction(newAction as IMarginAction);
      setAmount('');
    }, []);

    const handleAmountChange = useCallback((value: string) => {
      if (!validateSizeInput(value, 2)) return false;
      setAmount(value);
    }, []);

    const maxAmount = action === 'add' ? maxAdd : maxRemove;
    const handleMaxPress = useCallback(() => {
      handleAmountChange(maxAmount.toFixed(2, BigNumber.ROUND_DOWN));
    }, [handleAmountChange, maxAmount]);

    const isValidAmount = useMemo(() => {
      const amountBN = new BigNumber(amount || '0');
      if (amountBN.isNaN() || amountBN.lte(0)) return false;

      return amountBN.lte(maxAmount);
    }, [amount, maxAmount]);

    const handleSubmit = useCallback(async () => {
      if (
        !isPositionSessionCurrent() ||
        !isValidAmount ||
        assetId === null ||
        !currentPosition
      )
        return;

      setIsSubmitting(true);
      try {
        const isBuy = new BigNumber(currentPosition.szi || '0').gte(0);
        const amountNumber = new BigNumber(amount).multipliedBy(1e6);
        const ntli = action === 'add' ? amountNumber : amountNumber.negated();

        await hyperliquidActions.current.updateIsolatedMargin({
          tradingUiMode,
          expectedAccountAddress,
          asset: assetId,
          isBuy,
          ntli: ntli.toNumber(),
        });

        onClose();
      } catch (error) {
        console.error('[AdjustPositionMargin] Submit failed:', error);
        // Error already handled by withToast in action
      } finally {
        setIsSubmitting(false);
      }
    }, [
      isPositionSessionCurrent,
      tradingUiMode,
      expectedAccountAddress,
      isValidAmount,
      assetId,
      amount,
      action,
      currentPosition,
      onClose,
      hyperliquidActions,
    ]);

    if (!currentPosition || assetId === null) {
      return null;
    }

    const customSuffix = (
      <Select
        testID="perp-custom-suffix-select"
        items={selectItems}
        value={action}
        onChange={handleActionChange}
        title={intl.formatMessage({
          id: ETranslations.perp_position_margin,
        })}
        floatingPanelProps={{
          width: 120,
        }}
        renderTrigger={({ label: selectedLabel }) => (
          <XStack alignItems="center" gap="$1" cursor="default">
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {selectedLabel}
            </SizableText>
            <Icon
              name="ChevronTriangleDownSmallSolid"
              size="$4"
              color="$iconSubdued"
            />
          </XStack>
        )}
      />
    );

    const confirmButton = (
      <TradingGuardWrapper buttonSize={dialogButtonSize}>
        <Button
          testID="perp-btn"
          size={dialogButtonSize}
          variant="primary"
          onPress={handleSubmit}
          disabled={!isValidAmount || isSubmitting}
          loading={isSubmitting}
        >
          {intl.formatMessage({
            id: ETranslations.global_confirm,
          })}
        </Button>
      </TradingGuardWrapper>
    );

    const renderForm = (actionPinned: boolean) => (
      <YStack flex={1}>
        <YStack flex={1} gap="$4" pb={platformEnv.isNative ? '$6' : '$4'}>
          {/* Position Info */}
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
                  id: ETranslations.perp_position_margin,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">
                {numberFormat(
                  currentMarginUsed
                    .decimalPlaces(2, BigNumber.ROUND_DOWN)
                    .toFixed(2),
                  {
                    formatter: 'value',
                    formatterOptions: { currency: '$' },
                  },
                )}
              </SizableText>
            </XStack>

            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_position_liq_price,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium">{liquidationPrice}</SizableText>
            </XStack>
          </YStack>

          <YStack gap="$3">
            <TradingFormInput
              label={intl.formatMessage({
                id: ETranslations.dexmarket_details_history_amount,
              })}
              value={amount}
              onChange={handleAmountChange}
              keypadShortcuts={
                tradingUiMode === 'simple'
                  ? undefined
                  : getSizeKeypadShortcuts({
                      intl,
                      maxAmount,
                      decimals: 2,
                      onAmountChange: handleAmountChange,
                    })
              }
              customSuffix={customSuffix}
              placeholder="0.00"
              keyboardType="decimal-pad"
              ifOnDialog
            />

            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMd" color="$textSubdued">
                {action === 'add'
                  ? intl.formatMessage({
                      id: ETranslations.perp_trading_adjust_margin_max,
                    })
                  : intl.formatMessage({
                      id: ETranslations.perp_trading_adjust_margin_min,
                    })}
              </SizableText>
              <XStack gap="$1" alignItems="center">
                <SizableText size="$bodyMdMedium">
                  {numberFormat(maxAmount.toFixed(2, BigNumber.ROUND_DOWN), {
                    formatter: 'value',
                    formatterOptions: { currency: '$' },
                  })}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  color="$textInteractive"
                  onPress={handleMaxPress}
                >
                  {intl.formatMessage({
                    id: ETranslations.dexmarket_custom_filters_max,
                  })}
                </SizableText>
              </XStack>
            </XStack>
          </YStack>
        </YStack>

        {actionPinned ? null : confirmButton}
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

AdjustPositionMarginForm.displayName = 'AdjustPositionMarginForm';

export function showAdjustPositionMarginDialog({
  tradingUiMode,
  coin,
  expectedAccountAddress,
  dialog,
  intl,
}: IAdjustPositionMarginParams & {
  dialog: ReturnType<typeof useInPageDialog>;
  intl: IntlShape;
}) {
  // Keep desktop, web, and Android globally scoped; only iOS needs page-sheet
  // presentation to match other Perps sheets and avoid UIKit .pageSheet gaps.
  const DialogInstance = platformEnv.isNativeIOS ? dialog : Dialog;

  const dialogInstance = DialogInstance.show({
    title: intl.formatMessage({
      id: ETranslations.perp_trading_adjust_margin,
    }),
    sheetDragArea: platformEnv.isNativeAndroid ? 'header' : undefined,

    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <AdjustPositionMarginForm
            tradingUiMode={tradingUiMode}
            coin={coin}
            expectedAccountAddress={expectedAccountAddress}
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
