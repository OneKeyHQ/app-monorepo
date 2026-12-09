import { useIntl } from 'react-intl';

import { Page, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnFooterFade } from '../../../Staking/components/EarnFooterFade';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
} from '../../../Staking/components/EarnFormFooter';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { EarnDoneHeader, formatDoneAmount } from './EarnDepositDone';
import { EarnDoneReceiptRow } from './EarnDoneReceiptRow';

// A loan's repayment once it is out, on every platform (12-06 GLOBAL-15): the
// done views' top, one receipt row (the market, what was repaid), then Done.
// No Health Factor or debt left: until the position refreshes they would read
// the old values
export function EarnRepayDone({
  symbol,
  amount,
  target,
  targetLogoURI,
  onDone,
}: {
  symbol: string;
  amount: string;
  // The market the loan is in
  target?: string;
  targetLogoURI?: string;
  onDone: () => void;
}) {
  const intl = useIntl();
  const isWide = useIsEarnDesktopDesign();
  return (
    <>
      <YStack
        testID="earn-repay-done"
        px="$5"
        pt="$5"
        pb="$5"
        gap={isWide ? '$6' : '$8'}
      >
        <EarnDoneHeader />
        <EarnDoneReceiptRow
          target={target}
          targetLogoURI={targetLogoURI}
          amount={formatDoneAmount(amount, symbol)}
        />
      </YStack>
      <Page.Footer>
        <EarnFooterFade fadesIn>
          <Page.FooterActions
            pb="$3"
            onConfirmText={intl.formatMessage({
              id: ETranslations.global_done,
            })}
            onConfirm={onDone}
            buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
            confirmButtonProps={{
              ...EARN_HALF_BUTTON,
              w: '100%',
              testID: 'earn-repay-done-finish',
            }}
          />
        </EarnFooterFade>
      </Page.Footer>
    </>
  );
}
