import { Stack } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { LOAN_BAR_SURFACES, useLoanToneColors } from './loanToneColors';

import type { ILoanLtvTone } from './loanLtvBar.types';

const WALL_WIDTH = 2;

const clamp = (share: number) => Math.min(1, Math.max(0, share));
const toPercent = (share: number) => `${clamp(share) * 100}%` as const;

/**
 * The LTV bar in small, to be read and not moved: what is borrowed already
 * in grey, the loan in the color of the health factor it leaves, the limit
 * as a tick, and where the collateral is sold in red. The hover legend
 * behind the LTV label draws its sample with it. The market cards carried
 * one each for a day and lost it (11-12): a card says its limit as a figure
 */
export function LoanLtvMiniBar({
  used = 0,
  value,
  cap,
  liquidation,
  tone,
  height = 16,
  trackHeight = 6,
  thumbSize = 12,
}: {
  // Shares of the bar's width: the debt already there, then with this loan
  used?: number;
  value?: number;
  // The most the loan may be, and where the market sells the collateral
  cap?: number;
  liquidation?: number;
  tone: ILoanLtvTone;
  height?: number;
  trackHeight?: number;
  thumbSize?: number;
}) {
  const { fill } = useLoanToneColors();
  const surfaces =
    LOAN_BAR_SURFACES[useThemeVariant() === 'light' ? 'light' : 'dark'];
  // Without a loan the bar keeps what is borrowed there already
  const usedEnd =
    value === undefined ? clamp(used) : Math.min(clamp(used), clamp(value));
  return (
    <Stack h={height} aria-hidden>
      <Stack
        position="absolute"
        left={0}
        right={0}
        top={(height - trackHeight) / 2}
        h={trackHeight}
        borderRadius="$full"
        overflow="hidden"
        backgroundColor={surfaces.track}
      >
        {cap !== undefined ? (
          <Stack
            position="absolute"
            top={0}
            bottom={0}
            left={toPercent(cap)}
            right={0}
            backgroundColor={surfaces.locked}
          />
        ) : null}
        {usedEnd > 0 ? (
          <Stack
            position="absolute"
            top={0}
            bottom={0}
            left={0}
            w={toPercent(usedEnd)}
            backgroundColor={surfaces.used}
          />
        ) : null}
        {value !== undefined && clamp(value) > usedEnd ? (
          <Stack
            position="absolute"
            top={0}
            bottom={0}
            left={toPercent(usedEnd)}
            w={toPercent(clamp(value) - usedEnd)}
            backgroundColor={fill[tone]}
          />
        ) : null}
        {liquidation !== undefined && liquidation < 1 ? (
          <Stack
            position="absolute"
            top={0}
            bottom={0}
            left={toPercent(liquidation)}
            right={0}
            backgroundColor={fill.critical}
          />
        ) : null}
      </Stack>
      {cap !== undefined ? (
        <Stack
          position="absolute"
          top={1}
          bottom={1}
          left={toPercent(cap)}
          w={WALL_WIDTH}
          // Centered on the cap, as the thumb is on its value
          ml={-WALL_WIDTH / 2}
          borderRadius="$full"
          backgroundColor={surfaces.wall}
        />
      ) : null}
      {value !== undefined && value > 0 ? (
        <Stack
          position="absolute"
          top={(height - thumbSize) / 2}
          left={toPercent(value)}
          w={thumbSize}
          h={thumbSize}
          ml={-thumbSize / 2}
          borderRadius="$full"
          backgroundColor={surfaces.thumb}
          // The form's thumb's own edge, which keeps a white dot in view on
          // a light card; a hairline where there are no shadows
          {...(platformEnv.isNative
            ? { borderWidth: 0.5, borderColor: '$borderSubdued' }
            : { style: { boxShadow: surfaces.thumbShadow } })}
        />
      ) : null}
    </Stack>
  );
}
