import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Dialog,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useEnsureTradingEnabled } from '../../hooks/useEnableTradingWithDepositFallback';
import { usePerpsAccountScopedCacheAddress } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { isPerpsAccountAddressMatched } from '../../utils/accountScopedData';
import {
  PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../PerpDialogLayout';
import { TradingGuardWrapper } from '../TradingGuardWrapper';

type ICloseType = 'market' | 'limit';

interface ICloseAllPositionsContentProps {
  onClose?: () => void;
  filterByCoin?: string;
  scopedAccountAddress?: string | null;
}

function CloseAllPositionsContent({
  onClose,
  filterByCoin,
  scopedAccountAddress,
}: ICloseAllPositionsContentProps) {
  const actions = useHyperliquidActions();
  const dialogButtonSize = usePerpDialogButtonSize();
  const ensureTradingEnabled = useEnsureTradingEnabled();
  const intl = useIntl();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const currentScopedAccountAddress = usePerpsAccountScopedCacheAddress();
  const [expectedAccountAddress] = useState(
    scopedAccountAddress ?? currentScopedAccountAddress,
  );
  const canSubmit =
    isPerpsAccountAddressMatched({
      activeAccountAddress: activeAccount?.accountAddress,
      dataAccountAddress: expectedAccountAddress,
    }) &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: currentScopedAccountAddress,
      dataAccountAddress: expectedAccountAddress,
    });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [closeType, setCloseType] = useState<ICloseType>('market');

  const handleConfirm = useCallback(async () => {
    if (isSubmitting || !canSubmit || !expectedAccountAddress) return;

    setIsSubmitting(true);
    try {
      await ensureTradingEnabled();
      await actions.current.closeAllPositions(
        closeType,
        filterByCoin,
        expectedAccountAddress,
      );
      // Small delay to ensure all operations complete and toast is visible
      // Reset state when dialog closes to prevent race condition
      setTimeout(() => {
        setIsSubmitting(false);
        onClose?.();
      }, 300);
    } catch (error) {
      console.error('Close all positions failed:', error);
      setIsSubmitting(false);
    }
  }, [
    actions,
    canSubmit,
    closeType,
    ensureTradingEnabled,
    expectedAccountAddress,
    filterByCoin,
    isSubmitting,
    onClose,
  ]);

  const buttonText = useMemo(() => {
    if (isSubmitting) {
      return intl.formatMessage({
        id: ETranslations.perp_toast_closing_position,
      });
    }

    return intl.formatMessage({
      id: ETranslations.perp_confirm_order,
    });
  }, [isSubmitting, intl]);

  return (
    <YStack gap="$4" p="$1">
      {/* Description */}
      <SizableText size="$bodyMd" color="$textSubdued">
        {filterByCoin
          ? // TODO: Add translation key perp_close_all_msg_filtered when i18n updates are available
            'This will close all positions for the selected token. This action cannot be undone.'
          : intl.formatMessage({
              id: ETranslations.perp_close_all_msg,
            })}
      </SizableText>

      {/* Close Type Options */}
      <YStack>
        {/* Market Close */}
        <XStack>
          <Checkbox
            testID="perp-button-text-checkbox"
            labelProps={{
              fontSize: '$bodyMd',
            }}
            label={intl.formatMessage({
              id: ETranslations.perp_close_all_market,
            })}
            value={closeType === 'market'}
            onChange={(checked) => {
              if (checked) {
                setCloseType('market');
              }
            }}
          />
        </XStack>

        {/* Limit Close at Mid Price */}
        <XStack>
          <Checkbox
            testID="perp-checkbox"
            labelProps={{
              fontSize: '$bodyMd',
            }}
            label={intl.formatMessage({
              id: ETranslations.perp_close_all_limit,
            })}
            value={closeType === 'limit'}
            onChange={(checked) => {
              if (checked) {
                setCloseType('limit');
              }
            }}
          />
        </XStack>
      </YStack>

      <YStack pt={platformEnv.isNative ? '$4' : 0}>
        <TradingGuardWrapper buttonSize={dialogButtonSize}>
          <Button
            testID="perp-btn"
            variant="primary"
            size={dialogButtonSize}
            disabled={isSubmitting || !canSubmit}
            loading={isSubmitting}
            onPress={handleConfirm}
          >
            {buttonText}
          </Button>
        </TradingGuardWrapper>
      </YStack>
    </YStack>
  );
}

export function showCloseAllPositionsDialog(
  filterByCoin?: string,
  scopedAccountAddress?: string | null,
) {
  const dialogInstance = Dialog.show({
    // eslint-disable-next-line onekey/no-app-locale-main-thread
    title: appLocale.intl.formatMessage({
      id: ETranslations.perp_position_close,
    }),
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <CloseAllPositionsContent
            onClose={() => {
              void dialogInstance.close();
            }}
            filterByCoin={filterByCoin}
            scopedAccountAddress={scopedAccountAddress}
          />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
    contentContainerProps: PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
    showFooter: false,
    onClose: () => {
      void dialogInstance.close();
    },
  });

  return dialogInstance;
}
