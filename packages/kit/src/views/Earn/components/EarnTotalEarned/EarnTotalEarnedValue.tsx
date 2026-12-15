import { useEffect, useState } from 'react';

import { SizableText, XStack, getFontSize } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import {
  formatEarnEarnings,
  formatEarnEarningsZero,
  formatEarnLiveEarnings,
  formatEarnSyncingEarnings,
  isEarnEarningsTicking,
} from '../../utils/earnEarningsFormat';
import { ASTERISK_DROP } from '../desktopHome/EarnTickingTotal';

import type { IEarnEarningsUnit } from '../../utils/earnEarningsFormat';
import type BigNumber from 'bignumber.js';

const TICK_MS = 1000;
const HIDDEN_TEXT = '****';

export type IEarnTotalEarnedHiddenProps = {
  /**
   * The masked figure's color: plain by default, subdued where the masked
   * figures beside it are (the line under the home's net worth)
   */
  hiddenColor?: '$text' | '$textSubdued';
  /**
   * Lowers the masked figure's asterisks onto the line its digits fill, as
   * the desktop hero's masked figures are
   */
  lowerHiddenAsterisks?: boolean;
};

type IMaskedFigureProps = Omit<ISizableTextProps, 'children' | 'color'> &
  IEarnTotalEarnedHiddenProps;

function MaskedFigure({
  hiddenColor = '$text',
  lowerHiddenAsterisks = false,
  ...textProps
}: IMaskedFigureProps) {
  return (
    <SizableText
      {...textProps}
      color={hiddenColor}
      {...(lowerHiddenAsterisks
        ? {
            y: Math.round(
              getFontSize(textProps.size ?? '$bodyMd') * ASTERISK_DROP,
            ),
          }
        : undefined)}
    >
      {HIDDEN_TEXT}
    </SizableText>
  );
}

export type IEarnTotalEarnedValueProps = IMaskedFigureProps & {
  value: BigNumber.Value;
  unit: IEarnEarningsUnit;
  /**
   * The position's status is 'syncing': a figure not counted yet reads as an
   * unsigned, subdued "0.00 USDC" (D833) instead of "+0 USDC"
   */
  syncing?: boolean;
};

/**
 * A Total earned figure: signed, in the success color only for a gain, and
 * "****" while amounts are hidden. Nothing for a value that is not a number.
 */
export function EarnTotalEarnedValue({
  value,
  unit,
  syncing = false,
  hiddenColor,
  lowerHiddenAsterisks,
  ...textProps
}: IEarnTotalEarnedValueProps) {
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const display = syncing
    ? formatEarnSyncingEarnings(value, unit)
    : formatEarnEarnings(value, unit);
  if (!display) {
    return null;
  }
  if (hideValue) {
    return (
      <MaskedFigure
        {...textProps}
        hiddenColor={hiddenColor}
        lowerHiddenAsterisks={lowerHiddenAsterisks}
      />
    );
  }
  return (
    <SizableText {...textProps} color={display.color}>
      {display.text}
    </SizableText>
  );
}

/**
 * Total earned for an account that has earned nothing and earns nothing yet:
 * an unsigned "$0.00" in the plain color (D120), "****" while amounts are
 * hidden.
 */
export function EarnTotalEarnedZeroValue({
  unit,
  hiddenColor,
  lowerHiddenAsterisks,
  ...textProps
}: IMaskedFigureProps & { unit: IEarnEarningsUnit }) {
  const [{ hideValue }] = useSettingsValuePersistAtom();
  if (hideValue) {
    return (
      <MaskedFigure
        {...textProps}
        hiddenColor={hiddenColor}
        lowerHiddenAsterisks={lowerHiddenAsterisks}
      />
    );
  }
  return (
    <SizableText {...textProps} color="$text">
      {formatEarnEarningsZero(unit)}
    </SizableText>
  );
}

// The time, read again every second while running
function useTickingNow(isRunning: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isRunning) {
      return undefined;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isRunning]);
  return now;
}

export type IEarnTotalEarnedLiveValueProps = IEarnTotalEarnedHiddenProps & {
  /** The account's all-time total: account.periods.all.total.fiatValue */
  value: BigNumber.Value;
  /** The sign of the request currency */
  currency: string;
  /** account.ratePerDay.fiatValue */
  ratePerDay: BigNumber.Value;
  /** The response's asOf, in ms */
  asOf: number;
  /** Stands still, e.g. while the page is off screen or loading */
  paused?: boolean;
  size?: ISizableTextProps['size'];
  testID?: string;
};

/**
 * The account's Total earned as it counts on between refreshes (state C):
 * the figure, then its further decimals dimmed, the last changing about once
 * a second. It stands still at a rate of 0 or below, for a loss, while
 * paused, and while amounts are hidden ("****"). It holds the clock, so what
 * is around it is not drawn again at every tick.
 */
export function EarnTotalEarnedLiveValue({
  value,
  currency,
  ratePerDay,
  asOf,
  paused = false,
  size = '$bodyMdMedium',
  testID,
  hiddenColor,
  lowerHiddenAsterisks,
}: IEarnTotalEarnedLiveValueProps) {
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const now = useTickingNow(
    !paused && !hideValue && isEarnEarningsTicking(value, ratePerDay),
  );
  if (hideValue) {
    return (
      <MaskedFigure
        size={size}
        testID={testID}
        hiddenColor={hiddenColor}
        lowerHiddenAsterisks={lowerHiddenAsterisks}
      />
    );
  }
  const display = formatEarnLiveEarnings({
    value,
    currency,
    ratePerDay,
    elapsedMs: now - asOf,
  });
  if (!display) {
    return null;
  }
  return (
    <XStack ai="baseline" minWidth={0} testID={testID}>
      <SizableText size={size} color={display.color} numberOfLines={1}>
        {display.text}
      </SizableText>
      {display.tail ? (
        <SizableText
          size={size}
          color={display.color}
          opacity={0.5}
          numberOfLines={1}
        >
          {display.tail}
        </SizableText>
      ) : null}
    </XStack>
  );
}
