import { memo, useContext } from 'react';

import { StyleSheet } from 'react-native';

import { IconButton, Stack, YStack, useTheme } from '@onekeyhq/components';
import { s } from '@onekeyhq/components/src/utils/scale';
import {
  useSwapActions,
  useSwapFromTokenAmountAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectTokenDetailFetchingAtom,
  useSwapSelectedFromTokenBalanceAtom,
  useSwapSelectedToTokenBalanceAtom,
  useSwapToTokenAmountAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { validateAmountInput } from '@onekeyhq/kit/src/utils/validateAmountInput';
import { getSwapDisplayDecimals } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';

import {
  SwapTabPrefillPendingContext,
  useSwapFromAccountNetworkSync,
} from '../../hooks/useSwapAccount';
import { useSwapLimitPriceCheck } from '../../hooks/useSwapPro';
import { useSwapQuoteProgressState } from '../../hooks/useSwapState';
import { SwapTestIDs } from '../../testIDs';

import { useSwapUsesAmountKeypad } from './SwapAmountKeypadContext';
import SwapInputContainer, {
  SWAP_RAISED_DROP_SHADOW,
  SWAP_RAISED_SHADOW,
} from './SwapInputContainer';

const SWAP_CARDS_GAP = s(8);
// With the in-app keypad the cards drop their From / To row, and the arrow
// between them carries the direction alone: 44pt rather than about 30pt,
// its icon 24pt and a step darker
const KEYPAD_ARROW_SIZE = 44;

interface ISwapQuoteInputProps {
  selectLoading?: boolean;
  onSelectToken: (type: ESwapDirectionType) => void;
  onSelectPercentageStage?: (stage: number) => void;
  onBalanceMaxPress?: () => void;
  autoFocusFromInput?: boolean;
}

const SwapQuoteInput = ({
  onSelectToken,
  selectLoading,
  onBalanceMaxPress,
  onSelectPercentageStage,
  autoFocusFromInput,
}: ISwapQuoteInputProps) => {
  const [fromInputAmount] = useSwapFromTokenAmountAtom();
  const [toInputAmount] = useSwapToTokenAmountAtom();
  const { isQuotePresentationLoading } = useSwapQuoteProgressState();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [swapTokenDetailLoading] = useSwapSelectTokenDetailFetchingAtom();
  const { alternationToken, setSwapUserInputAmount } = useSwapActions().current;
  const [fromTokenBalance] = useSwapSelectedFromTokenBalanceAtom();
  const [toTokenBalance] = useSwapSelectedToTokenBalanceAtom();
  const prefillPending = useContext(SwapTabPrefillPendingContext);
  useSwapFromAccountNetworkSync(prefillPending);
  const theme = useTheme();
  // Raised like the pay card it overlaps. Native draws the hairline as a ring
  // so the button keeps its size.
  const switchButtonRaisedProps = platformEnv.isNative
    ? {
        style: {
          boxShadow: `0 0 0 ${StyleSheet.hairlineWidth}px ${theme.borderSubdued.val}, ${SWAP_RAISED_DROP_SHADOW}`,
        },
      }
    : { boxShadow: SWAP_RAISED_SHADOW };

  const usesAmountKeypad = useSwapUsesAmountKeypad();

  useSwapLimitPriceCheck(fromToken, toToken);

  return (
    <YStack>
      <SwapInputContainer
        autoFocusOnPageFocus={autoFocusFromInput}
        token={fromToken}
        direction={ESwapDirectionType.FROM}
        inputLoading={isQuotePresentationLoading}
        selectTokenLoading={selectLoading}
        onAmountChange={(value) => {
          const valid = validateAmountInput(
            value,
            getSwapDisplayDecimals(
              fromToken?.decimals,
              fromToken?.balanceMultiplier,
            ),
          );
          if (valid) {
            setSwapUserInputAmount(ESwapDirectionType.FROM, {
              value,
              isInput: true,
            });
          }
          return valid;
        }}
        onSelectPercentageStage={onSelectPercentageStage}
        amountValue={fromInputAmount.value}
        onBalanceMaxPress={onBalanceMaxPress}
        onSelectToken={onSelectToken}
        balance={fromTokenBalance}
        balanceLoading={swapTokenDetailLoading.from}
      />
      {/* Overlap both cards equally without measuring a scaled modal. */}
      <Stack
        alignSelf="center"
        justifyContent="center"
        height={KEYPAD_ARROW_SIZE}
        my={(SWAP_CARDS_GAP - KEYPAD_ARROW_SIZE) / 2}
        zIndex={10}
        pointerEvents="box-none"
      >
        <IconButton
          testID={SwapTestIDs.switchTokensButton}
          alignSelf="center"
          bg="$bgApp"
          variant="tertiary"
          // A one-way arrow shows the trade direction; pressing it still
          // swaps the two tokens.
          icon="ArrowBottomOutline"
          iconProps={{
            color: usesAmountKeypad ? '$iconActive' : '$icon',
          }}
          size="small"
          {...(usesAmountKeypad && {
            iconSize: '$6' as const,
            p: '$0' as const,
            m: 0,
            width: KEYPAD_ARROW_SIZE,
            height: KEYPAD_ARROW_SIZE,
          })}
          disabled={swapTokenDetailLoading.from || swapTokenDetailLoading.to}
          onPress={alternationToken}
          borderWidth="$1"
          {...switchButtonRaisedProps}
          cursor="pointer"
          hoverStyle={{}}
          pressStyle={{}}
          opacity={1}
        />
      </Stack>
      <SwapInputContainer
        token={toToken}
        inputLoading={isQuotePresentationLoading}
        selectTokenLoading={selectLoading}
        direction={ESwapDirectionType.TO}
        onAmountChange={(value) => {
          if (
            validateAmountInput(
              value,
              getSwapDisplayDecimals(
                toToken?.decimals,
                toToken?.balanceMultiplier,
              ),
            )
          ) {
            setSwapUserInputAmount(ESwapDirectionType.TO, {
              value,
              isInput: true,
            });
          }
        }}
        amountValue={toInputAmount.value}
        onSelectToken={onSelectToken}
        balance={toTokenBalance}
        balanceLoading={swapTokenDetailLoading.to}
      />
    </YStack>
  );
};

export default memo(SwapQuoteInput);
