import { useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Badge,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import type { ColorTokens, IYStackProps } from '@onekeyhq/components';
import { ANIMATE_ONLY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { EarnFormFold } from '@onekeyhq/kit/src/components/EarnFormFold';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { withNetApyGainColor } from '../../../Borrow/components/borrowOverview.utils';
import { resolveHealthFactorValueColor } from '../../../Borrow/components/healthFactorValueColor';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import {
  LOAN_HEALTH_TEXT_COLOR,
  getLoanHealthTone,
} from '../../pages/EarnLoanRouter/loanRouter.utils';
import { getListFoldTiming } from '../../utils/earnListFoldTiming';
import { getListRowMotion } from '../../utils/earnListMotion';

import {
  formatLoanPositionNetApy,
  readLoanHealth,
  summarizeLoanPosition,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import { ASTERISK_DROP } from './EarnTickingTotal';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

// The wide rows' columns (D150): the market takes what is left, keeping room
// for its name; what backs the loan, what it borrows, its Net APY and its
// Health Factor stand right-aligned under their labels, then the row's
// chevron. The two amounts give way as the window narrows, down to their
// logos and figures. The labels and the fold's line keep them (D158)
export const YOUR_LOANS_CELL = {
  market: { flex: 1, minWidth: 148 },
  amount: { flexBasis: 220, flexShrink: 1, minWidth: 150 },
  netApy: { w: 112, flexShrink: 0 },
  health: { w: 160, flexShrink: 0 },
  chevron: { w: 48, flexShrink: 0 },
} as const;
export const YOUR_LOANS_COLUMN_GAP = '$3';

/**
 * A loan's Health Factor as the Borrow page shows it: the figure in its
 * tier's color, and the server's tag once the loan is at risk. Healthy, for
 * the fold, is a figure in the healthy tier with no risk tag
 */
export function readYourLoanHealth(entry: IEarnDesktopAccountMarket) {
  const health = readLoanHealth(entry.healthFactor);
  let color: ColorTokens | undefined;
  if (health.detail) {
    color = resolveHealthFactorValueColor(health.detail);
  } else if (health.value !== undefined) {
    color = LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(health.value)];
  }
  const status = health.detail?.status;
  const riskStatus =
    status?.tag && (status.badge === 'warning' || status.badge === 'critical')
      ? status
      : undefined;
  return {
    text: health.text,
    color,
    riskStatus,
    isHealthy:
      !riskStatus &&
      health.value !== undefined &&
      getLoanHealthTone(health.value) === 'success',
  };
}

export const isYourLoanHealthy = (entry: IEarnDesktopAccountMarket) =>
  readYourLoanHealth(entry).isHealthy;

type IYourLoanAmountSize = '$bodyLgMedium' | '$bodyMdMedium' | '$bodyMd';

// An amount the eye hides, its asterisks dropped onto the line the figures
// fill, as the home's other amounts
export function EarnYourLoanAmount({
  value,
  size = '$bodyLgMedium',
  color,
}: {
  value: number;
  size?: IYourLoanAmountSize;
  color?: ColorTokens;
}) {
  const { symbol: currency } = useCurrency();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  return (
    <NumberSizeableTextWrapper
      hideValue
      size={size}
      color={color}
      formatter="value"
      formatterOptions={{ currency }}
      numberOfLines={1}
      fontVariant={['tabular-nums']}
      y={isHidden ? Math.round(getFontSize(size) * ASTERISK_DROP) : undefined}
    >
      {String(value)}
    </NumberSizeableTextWrapper>
  );
}

/**
 * A loan's Net APY as its card on My portfolio writes it
 * (formatLoanPositionNetApy): green for a gain; a loss in the color of the
 * text around it, the normal cost of a loan, as the Loans list writes it
 * (12-08); a dash without a figure
 */
export function EarnYourLoanNetApy({
  entry,
  size = '$bodyLgMedium',
  color,
}: {
  entry: IEarnDesktopAccountMarket;
  size?: '$bodyLgMedium' | '$bodyMd';
  /** The color of the text around it, for all but a gain */
  color?: ColorTokens;
}) {
  const text = formatLoanPositionNetApy(entry.reserves);
  const isGain =
    withNetApyGainColor(text ? { text } : undefined)?.color === '$textSuccess';
  return (
    <SizableText
      size={size}
      color={isGain ? '$textSuccess' : color}
      numberOfLines={1}
      fontVariant={['tabular-nums']}
    >
      {text ?? '–'}
    </SizableText>
  );
}

/**
 * A loan in three lines, on a phone (P401) and in a narrow window: the
 * market, what is borrowed in it and its Net APY; its Health Factor, with the
 * server's tag where the label was once the loan is at risk (P507)
 */
export function EarnYourLoanCompactCells({
  entry,
}: {
  entry: IEarnDesktopAccountMarket;
}) {
  const intl = useIntl();
  const { market } = entry;
  const position = summarizeLoanPosition(entry.reserves);
  const health = readYourLoanHealth(entry);
  return (
    <>
      <ProtocolImage
        logoURI={market.logoURI}
        networkLogoURI={market.network.logoURI}
      />
      <YStack flex={1} minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1}>
          {getBorrowMarketLabel(market)}
        </SizableText>
        <XStack ai="center" gap="$1" minWidth={0}>
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={0}
          >
            {intl.formatMessage({
              id: ETranslations.wallet_defi_asset_type_borrowed,
            })}
          </SizableText>
          <EarnYourLoanAmount
            value={position.debtValue}
            size="$bodyMd"
            color="$textSubdued"
          />
        </XStack>
        <XStack ai="center" gap="$1" minWidth={0}>
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={0}
          >
            {intl.formatMessage({ id: ETranslations.defi_net_apy })}
          </SizableText>
          <EarnYourLoanNetApy
            entry={entry}
            size="$bodyMd"
            color="$textSubdued"
          />
        </XStack>
      </YStack>
      <YStack ai="flex-end" flexShrink={0}>
        <SizableText
          size="$bodyLgMedium"
          color={health.color}
          numberOfLines={1}
          fontVariant={['tabular-nums']}
        >
          {health.text || '–'}
        </SizableText>
        {health.riskStatus ? (
          <Badge badgeType={health.riskStatus.badge}>
            {health.riskStatus.tag}
          </Badge>
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {intl.formatMessage({ id: ETranslations.defi_health_factor })}
          </SizableText>
        )}
      </YStack>
    </>
  );
}

/**
 * The healthy loans past the first five rows (splitYourLoans) under one line
 * (D157, D158, P506, P507): how many, what they hold and owe under the
 * columns when wide (Net APYs don't add up, so theirs stays empty), and that
 * they are healthy. The line is the group's
 * header, not a row: open or closed it keeps its place and shape, its chevron
 * turns, and the loans unfold under it as the holdings' further rows and My
 * portfolio's groups do (EarnFormFold; D159, P508)
 */
export function EarnYourLoansFold({
  loans,
  isWide,
  px,
  gap,
  testID,
  renderLoan,
}: {
  loans: IEarnDesktopAccountMarket[];
  /** The totals stand under the wide rows' columns */
  isWide: boolean;
  /** The rows' content inset, so the chevron sits under their logos */
  px: '$4' | '$pagePadding';
  gap: IYStackProps['gap'];
  testID: string;
  renderLoan: (entry: IEarnDesktopAccountMarket) => ReactNode;
}) {
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const reduceMotion = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const toggle = () => setIsOpen((prev) => !prev);
  const label = earnCopy.more(loans.length);
  let collateralValue = 0;
  let debtValue = 0;
  loans.forEach((entry) => {
    const position = summarizeLoanPosition(entry.reserves);
    collateralValue += position.collateralValue;
    debtValue += position.debtValue;
  });
  return (
    <YStack>
      <XStack
        testID={testID}
        role="button"
        aria-label={label}
        aria-expanded={isOpen}
        h={44}
        px={px}
        ai="center"
        gap={YOUR_LOANS_COLUMN_GAP}
        cursor="pointer"
        userSelect="none"
        pressStyle={{ opacity: 0.5 }}
        onPress={toggle}
        {...buildKeyboardPressProps(toggle, 2)}
      >
        <XStack
          flex={1}
          minWidth={isWide ? YOUR_LOANS_CELL.market.minWidth : 0}
          ai="center"
          gap="$3"
        >
          {/* In the logos' column: the chevron turns from › to ⌄ */}
          <XStack w="$9" flexShrink={0} jc="center">
            <Stack
              transition={reduceMotion ? undefined : 'quick'}
              animateOnly={ANIMATE_ONLY_TRANSFORM}
              rotate={isOpen ? '90deg' : '0deg'}
              transformOrigin="center"
            >
              <Icon name="ChevronRightSmallOutline" size="$5" color="$icon" />
            </Stack>
          </XStack>
          <SizableText
            size="$headingSm"
            numberOfLines={1}
            flex={1}
            minWidth={0}
          >
            {label}
          </SizableText>
        </XStack>
        {isWide ? (
          <>
            <XStack {...YOUR_LOANS_CELL.amount} jc="flex-end">
              <EarnYourLoanAmount
                value={collateralValue}
                size="$bodyMdMedium"
                color="$textSubdued"
              />
            </XStack>
            <XStack {...YOUR_LOANS_CELL.amount} jc="flex-end">
              <EarnYourLoanAmount
                value={debtValue}
                size="$bodyMdMedium"
                color="$textSubdued"
              />
            </XStack>
            <Stack {...YOUR_LOANS_CELL.netApy} />
          </>
        ) : null}
        <XStack
          w={isWide ? YOUR_LOANS_CELL.health.w : undefined}
          flexShrink={0}
          jc="flex-end"
        >
          <SizableText
            size="$bodyMdMedium"
            color="$textSuccess"
            numberOfLines={1}
          >
            {intl.formatMessage({
              id: ETranslations.perp_portfolio_health_status_healthy,
            })}
          </SizableText>
        </XStack>
        {isWide ? <Stack {...YOUR_LOANS_CELL.chevron} /> : null}
      </XStack>
      <EarnFormFold shows={isOpen} {...getListFoldTiming(isOpen, reduceMotion)}>
        <YStack gap={gap}>
          {loans.map((entry, index) => (
            <YStack
              key={buildBorrowMarketKey(entry.market)}
              {...getListRowMotion(index, reduceMotion)}
            >
              {renderLoan(entry)}
            </YStack>
          ))}
        </YStack>
      </EarnFormFold>
    </YStack>
  );
}
