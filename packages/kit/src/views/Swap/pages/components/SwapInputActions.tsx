import { useMemo } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  AnimatePresence,
  Button,
  Icon,
  SizableText,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { SwapPercentageInputStage } from '@onekeyhq/shared/types/swap/types';

import SwapPercentageStageBadge from '../../components/SwapPercentageStageBadge';
import { useSwapDepositEntryPress } from '../../hooks/useSwapDepositEntry';
import { useSwapStockTopUpRequest } from '../../hooks/useSwapStockTopUp';

const SwapInputActions = ({
  showPercentageInput,
  percentageInputDisabled = false,
  showActionBuy,
  isTwap,
  actionBuyHighlighted = true,
  onDepositClose = noop,
  onSelectStage,
  fromToken,
  accountInfo,
  activeAccount,
  preserveAccountForNetwork,
}: {
  // Web and desktop only: phones carry the stages on the bar above the
  // keyboard.
  showPercentageInput: boolean;
  percentageInputDisabled?: boolean;
  showActionBuy: boolean;
  isTwap?: boolean;
  // Green when the chip is the only recovery action; subdued when the main
  // button is already the top-up entry (zero or short balance).
  actionBuyHighlighted?: boolean;
  // Runs when the deposit modal closes so the surface can reload its own
  // balance; surfaces that never show the chip may leave it out.
  onDepositClose?: () => void;
  onSelectStage?: (stage: number) => void;
  fromToken?: ISwapToken;
  // The account resolved for the token network; withheld by callers while the
  // lookup is pending, in which case the chip resolves it from activeAccount.
  accountInfo?: IAccountSelectorActiveAccountInfo;
  activeAccount?: IAccountSelectorActiveAccountInfo;
  preserveAccountForNetwork?: boolean;
}) => {
  const intl = useIntl();
  const { gtSm } = useMedia();
  const needSwapPercentageInputStage = useMemo(
    () => (gtSm ? SwapPercentageInputStage : SwapPercentageInputStage.slice(1)),
    [gtSm],
  );

  const getStockTopUp = useSwapStockTopUpRequest();
  const handleBuyPress = useSwapDepositEntryPress({
    getStockTopUp,
    twapEntry: isTwap ? 'form' : undefined,
    token: fromToken,
    accountInfo,
    activeAccount,
    preserveAccountForNetwork,
    onClose: onDepositClose,
  });
  const actionBuyColor = actionBuyHighlighted
    ? '$textInteractive'
    : '$textSubdued';

  return (
    <XStack gap="$0.5">
      <AnimatePresence>
        {showActionBuy ? (
          <XStack
            transition="quick"
            animateOnly={ANIMATE_ONLY_OPACITY}
            enterStyle={{
              opacity: 0,
            }}
            exitStyle={{
              opacity: 0,
            }}
          >
            <Button
              testID="swap-btn"
              height="$5"
              px="$1.5"
              py="$0"
              pt={platformEnv.isNativeIOS ? '$1' : '$0'}
              bg="$bgSubdued"
              size="small"
              onPress={handleBuyPress}
            >
              <XStack ai="center" jc="center" gap="$1">
                <Icon
                  name="CreditCardCvvOutline"
                  size="$4"
                  color={actionBuyColor}
                  mt={platformEnv.isNative ? 2 : undefined}
                />
                <SizableText size="$bodySmMedium" color={actionBuyColor}>
                  {intl.formatMessage({ id: ETranslations.global_top_up })}
                </SizableText>
              </XStack>
            </Button>
          </XStack>
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {!platformEnv.isNative && showPercentageInput ? (
          <XStack
            transition="quick"
            animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
            enterStyle={{
              opacity: 0,
              x: 8,
            }}
            exitStyle={{
              opacity: 0,
              x: 4,
            }}
            gap="$0.5"
          >
            <>
              {needSwapPercentageInputStage.map((stage) => (
                <SwapPercentageStageBadge
                  key={`swap-percentage-input-stage-${stage}`}
                  stage={stage}
                  disabled={percentageInputDisabled}
                  onSelectStage={onSelectStage}
                />
              ))}
            </>
          </XStack>
        ) : null}
      </AnimatePresence>
    </XStack>
  );
};

export default SwapInputActions;
