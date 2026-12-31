import type { PropsWithChildren, ReactNode } from 'react';
import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, Spinner } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useKeylessSunset } from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset';
import { getKeylessDestinationWalletId } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { getBotWalletDisabledMessage } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import {
  type IPerpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountEnableTradingModeAtom,
  usePerpsActiveAccountIsAgentReadyAtom,
  usePerpsActiveAccountStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  useConfirmHyperliquidTerms,
  useRequestEnableTradingWithDepositFallback,
} from '../hooks/useEnableTradingWithDepositFallback';
import { useShowDepositWithdrawModal } from '../hooks/useShowDepositWithdrawModal';
import { getEnableTradingDialogConfirmDecision } from '../utils/enableTradingDialogConfirm';
import { getTradingButtonStyleProps } from '../utils/styleUtils';

import { showEnableTradingStepsDialog } from './TradingPanel/modals/EnableTradingStepsDialog';

// Stop mounted forms and QR sessions as soon as the policy changes, including
// direct mobile routes that did not go through the deposit menu.
export function PerpsDepositGuard({
  children,
  selectedAccount,
}: PropsWithChildren<{ selectedAccount?: IPerpsActiveAccountAtom }>) {
  const [activeAccount] = usePerpsActiveAccountAtom();
  const { isSunset } = useKeylessSunset();
  if (
    isSunset &&
    (getKeylessDestinationWalletId(activeAccount) ||
      (selectedAccount && getKeylessDestinationWalletId(selectedAccount)))
  ) {
    return (
      <SizableText p="$5" color="$textSubdued" textAlign="center">
        {getBotWalletDisabledMessage('addMoney', 'keylessSunset')}
      </SizableText>
    );
  }
  return children;
}

interface ITradingGuardWrapperProps {
  beforeDeposit?: () => void;
  children?: ReactNode;
  forceShowEnableTrading?: boolean;
  bypassEnableTradingGuard?: boolean;
  disabled?: boolean;
  buttonSize?: 'medium' | 'large';
}

function TradingGuardWrapperInternal({
  beforeDeposit,
  children,
  forceShowEnableTrading = false,
  bypassEnableTradingGuard = false,
  disabled = false,
  buttonSize = 'medium',
}: ITradingGuardWrapperProps) {
  const intl = useIntl();
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const [enableTradingMode] = usePerpsActiveAccountEnableTradingModeAtom();
  const [{ isAgentReady }] = usePerpsActiveAccountIsAgentReadyAtom();
  const confirmHyperliquidTerms = useConfirmHyperliquidTerms();
  const requestEnableTradingWithDepositFallback =
    useRequestEnableTradingWithDepositFallback();
  const { showDepositWithdrawModal } =
    useShowDepositWithdrawModal('tradingGuard');

  const shouldShowEnableTrading = useMemo(() => {
    if (bypassEnableTradingGuard) {
      return forceShowEnableTrading;
    }
    return forceShowEnableTrading || isAgentReady === false;
  }, [bypassEnableTradingGuard, forceShowEnableTrading, isAgentReady]);

  const isEnableTradingLoading = perpsAccountLoading.enableTradingLoading;
  const shouldShowEnableTradingStepsDialog =
    enableTradingMode.requiresExplicitEnableTrading;

  const buttonStyles = useMemo(() => {
    const isDisabled = disabled || isEnableTradingLoading;
    const styles = getTradingButtonStyleProps('long');
    return {
      bg: styles.bg,
      hoverStyle: isDisabled ? undefined : styles.hoverStyle,
      pressStyle: isDisabled ? undefined : styles.pressStyle,
      textColor: styles.textColor,
    };
  }, [disabled, isEnableTradingLoading]);

  const handleEnableTrading = useCallback(async () => {
    if (disabled || isEnableTradingLoading) {
      return;
    }

    if (shouldShowEnableTradingStepsDialog) {
      // The dialog must use a fresh status snapshot so the predicted
      // confirmations stay aligned with the enable-trading execution path.
      try {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
      } catch (error) {
        errorToastUtils.toastIfError(error);
        return;
      }
      const latestPerpsAccountStatus =
        (await perpsActiveAccountStatusAtom.get()) ?? perpsAccountStatus;
      if (
        getEnableTradingDialogConfirmDecision(latestPerpsAccountStatus) ===
        'deposit'
      ) {
        beforeDeposit?.();
        await showDepositWithdrawModal('deposit');
        return;
      }

      await showEnableTradingStepsDialog({
        accountStatus: latestPerpsAccountStatus,
        onConfirm: async ({ closeDialog }) => {
          const didAcceptTerms = await confirmHyperliquidTerms();
          if (!didAcceptTerms) {
            return {
              shouldContinue: false,
              status: undefined,
            };
          }
          return requestEnableTradingWithDepositFallback({
            beforeDeposit: () => {
              closeDialog();
              beforeDeposit?.();
            },
          });
        },
      });
      return;
    }

    const didAcceptTerms = await confirmHyperliquidTerms();
    if (!didAcceptTerms) {
      return;
    }

    await requestEnableTradingWithDepositFallback({ beforeDeposit });
  }, [
    beforeDeposit,
    confirmHyperliquidTerms,
    disabled,
    isEnableTradingLoading,
    perpsAccountStatus,
    requestEnableTradingWithDepositFallback,
    showDepositWithdrawModal,
    shouldShowEnableTradingStepsDialog,
  ]);

  if (perpsAccountLoading.selectAccountLoading) {
    return (
      <Button
        variant="primary"
        size={buttonSize}
        disabled
        childrenAsText={false}
        testID="perp-is-disabled-btn"
      >
        <Spinner />
      </Button>
    );
  }

  if (perpsAccountStatus.accountNotSupport) {
    return (
      <Button
        variant="secondary"
        size={buttonSize}
        disabled
        disabledStyle={{ opacity: 1 }}
        bg="$bgDisabled"
        color="$textDisabled"
        testID="perp-is-disabled-btn"
      >
        {intl.formatMessage({
          id: ETranslations.perp_trade_button_account_unsupported,
        })}
      </Button>
    );
  }

  if (shouldShowEnableTrading || !children) {
    return (
      <Button
        testID="perp-is-disabled-btn"
        variant="primary"
        size={buttonSize}
        disabled={disabled || isEnableTradingLoading}
        loading={isEnableTradingLoading}
        onPress={disabled ? undefined : handleEnableTrading}
        bg={buttonStyles.bg}
        hoverStyle={buttonStyles.hoverStyle}
        pressStyle={buttonStyles.pressStyle}
        color={buttonStyles.textColor}
      >
        {intl.formatMessage({
          id: ETranslations.perp_trade_button_enable_trading,
        })}
      </Button>
    );
  }

  return <>{children}</>;
}

const TradingGuardWrapper = memo(TradingGuardWrapperInternal);
TradingGuardWrapper.displayName = 'TradingGuardWrapper';

export { TradingGuardWrapper };
