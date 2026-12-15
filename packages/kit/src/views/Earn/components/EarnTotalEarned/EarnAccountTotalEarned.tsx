import { useIntl } from 'react-intl';

import { SizableText, XStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  hasEarnTotalEarnedHistory,
  isEarnTotalEarnedDataUsable,
} from './earnTotalEarned.utils';
import {
  EarnTotalEarnedLiveValue,
  EarnTotalEarnedZeroValue,
} from './EarnTotalEarnedValue';
import {
  EarnTotalEarnedTestIDs,
  EarnTotalEarnedWindow,
} from './EarnTotalEarnedWindow';

import type { IEarnTotalEarnedHiddenProps } from './EarnTotalEarnedValue';
import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';

export type IEarnAccountTotalEarnedLineProps = IEarnTotalEarnedHiddenProps & {
  /** The account's figures, once the server counts every position (state C) */
  totalEarned: IEarnAccountTotalEarned;
  /** The sign of the request currency */
  currency: string;
  /** Stands still, e.g. while the page is off screen */
  paused?: boolean;
  valueSize?: ISizableTextProps['size'];
  labelSize?: ISizableTextProps['size'];
  /** Under the window's figures: what the total leaves out, where it does */
  footnote?: string;
  testID?: string;
};

/**
 * An account row's Total earned where its 24h estimate stood: the figure as
 * it counts on, then its label, dotted where a press opens the window. An
 * account that has earned nothing and earns nothing yet reads "$0.00" beside
 * a plain label, with nothing to open (D120).
 */
export function EarnAccountTotalEarnedLine({
  totalEarned,
  currency,
  paused = false,
  valueSize = '$bodyMdMedium',
  labelSize = '$bodyMd',
  hiddenColor,
  lowerHiddenAsterisks,
  footnote,
  testID = EarnTotalEarnedTestIDs.trigger,
}: IEarnAccountTotalEarnedLineProps) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const label = intl.formatMessage({
    id: ETranslations.earn_referral_total_earned,
  });
  if (!hasEarnTotalEarnedHistory(totalEarned)) {
    return (
      <XStack testID={testID} ai="center" gap="$2">
        <EarnTotalEarnedZeroValue
          unit={{ currency }}
          size={valueSize}
          hiddenColor={hiddenColor}
          lowerHiddenAsterisks={lowerHiddenAsterisks}
        />
        <SizableText size={labelSize} color="$textSubdued">
          {label}
        </SizableText>
      </XStack>
    );
  }
  // The window opens neither while amounts are hidden nor without a figure
  // for every period
  const canOpen = !hideValue && isEarnTotalEarnedDataUsable(totalEarned.data);
  return (
    <EarnTotalEarnedWindow
      data={totalEarned.data}
      footnote={footnote}
      testID={testID}
    >
      <XStack ai="center" gap="$2">
        <EarnTotalEarnedLiveValue
          value={totalEarned.value}
          currency={currency}
          ratePerDay={totalEarned.ratePerDay}
          asOf={totalEarned.asOf}
          paused={paused}
          size={valueSize}
          hiddenColor={hiddenColor}
          lowerHiddenAsterisks={lowerHiddenAsterisks}
        />
        <SizableText
          size={labelSize}
          color="$textSubdued"
          textDecorationLine={canOpen ? 'underline' : undefined}
          textDecorationStyle={canOpen ? 'dotted' : undefined}
        >
          {label}
        </SizableText>
      </XStack>
    </EarnTotalEarnedWindow>
  );
}
