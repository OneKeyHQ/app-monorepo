import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  IconButton,
  Popover,
  SegmentControl,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IEarnEarningsPeriod,
  IEarnSource,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { formatEarnEarnings } from '../../utils/earnEarningsFormat';
import { buildKeyboardPressProps } from '../desktopHome/earnDesktopPressable';

import { useEarnEarningsPeriod } from './EarnEarningsPeriodContext';
import {
  EARN_EARNINGS_PERIODS,
  getEarnTotalEarnedRowSources,
  isEarnTotalEarnedDataUsable,
} from './earnTotalEarned.utils';

import type { IEarnTotalEarnedData } from './earnTotalEarned.utils';

export const EarnTotalEarnedTestIDs = {
  trigger: 'earn-total-earned-trigger',
  figure: 'earn-total-earned-figure',
  row: (source: IEarnSource) => `earn-total-earned-row-${source}`,
  footnote: 'earn-total-earned-footnote',
  close: 'earn-total-earned-close',
  period: (period: IEarnEarningsPeriod) => `earn-total-earned-period-${period}`,
  syncingHint: 'earn-total-earned-syncing-hint',
};

// The rolling 7, 30 and 365 days read as 1W, 1M and 1Y, as the APY charts' periods do
const PERIOD_LABELS: Record<IEarnEarningsPeriod, ETranslations> = {
  '7d': ETranslations.market_1w,
  '30d': ETranslations.market_1m,
  '365d': ETranslations.market_1y,
  all: ETranslations.global_all,
};

// The anchored window (D) and the phone's sheet (P), a size larger
const WINDOW_TEXT = {
  figure: '$headingXl',
  label: '$bodyMd',
  value: '$bodyMdMedium',
  note: '$bodySm',
} as const;
const SHEET_TEXT = {
  figure: '$heading2xl',
  label: '$bodyLg',
  value: '$bodyLgMedium',
  note: '$bodyMd',
} as const;

function useSourceLabels(): Partial<Record<IEarnSource, string>> {
  const intl = useIntl();
  return useMemo(
    () => ({
      yield: intl.formatMessage({ id: ETranslations.earn_yield }),
      // Not earn_rewards: in Chinese it reads the same as earn_yield
      rewards: intl.formatMessage({
        id: ETranslations.referral_earnings__title,
      }),
    }),
    [intl],
  );
}

function EarnTotalEarnedContent({
  data,
  period,
  onPeriodChange,
  footnote,
  isSheet,
  onClose,
}: {
  data: IEarnTotalEarnedData;
  period: IEarnEarningsPeriod;
  onPeriodChange: (period: IEarnEarningsPeriod) => void;
  footnote?: string;
  isSheet: boolean;
  onClose: () => void;
}) {
  const intl = useIntl();
  const sourceLabels = useSourceLabels();
  const text = isSheet ? SHEET_TEXT : WINDOW_TEXT;
  const figures = data.periods[period];
  const total = formatEarnEarnings(figures.total, data.unit);
  const rows = getEarnTotalEarnedRowSources(data.sources).map((source) => ({
    source,
    label: sourceLabels[source],
    value: formatEarnEarnings(figures[source], data.unit)?.text,
  }));
  // Rows only when every one can be named and written: rows that leave a
  // source out would not add up to the figure above them
  const shownRows = rows.every((row) => row.label && row.value) ? rows : [];
  const periodOptions = useMemo(
    () =>
      EARN_EARNINGS_PERIODS.map((value) => ({
        value,
        label: intl.formatMessage({ id: PERIOD_LABELS[value] }),
        testID: EarnTotalEarnedTestIDs.period(value),
      })),
    [intl],
  );
  const handlePeriodChange = useCallback(
    (value: string | number) => {
      const next = EARN_EARNINGS_PERIODS.find((item) => item === value);
      if (next) {
        onPeriodChange(next);
      }
    },
    [onPeriodChange],
  );
  const periodSwitch = (
    <SegmentControl
      fullWidth
      value={period}
      options={periodOptions}
      onChange={handlePeriodChange}
      slotBackgroundColor="$transparent"
      activeBackgroundColor="$bgActive"
      inactiveTextColor="$textSubdued"
      exposePressedState
      // The phone's 44 px track, so each period is large enough to tap
      size={isSheet ? 'large' : 'medium'}
    />
  );
  return (
    <YStack p={isSheet ? '$5' : '$4'}>
      {isSheet ? (
        // The periods take the sheet's title place, the close its corner
        <XStack ai="center" gap="$5">
          <Stack flex={1}>{periodSwitch}</Stack>
          <IconButton
            icon="CrossedSmallOutline"
            size="small"
            // Enter and Space close it from the keyboard too
            hotKey
            onPress={onClose}
            aria-label={intl.formatMessage({ id: ETranslations.global_close })}
            testID={EarnTotalEarnedTestIDs.close}
          />
        </XStack>
      ) : (
        periodSwitch
      )}
      <SizableText
        size={text.figure}
        color={total?.color ?? '$text'}
        mt={isSheet ? '$5' : '$4'}
        testID={EarnTotalEarnedTestIDs.figure}
      >
        {total?.text}
      </SizableText>
      {shownRows.length ? (
        <YStack gap={isSheet ? '$3' : '$2'} mt={isSheet ? '$4' : '$3'}>
          {shownRows.map((row) => (
            <XStack
              key={row.source}
              jc="space-between"
              gap="$4"
              testID={EarnTotalEarnedTestIDs.row(row.source)}
            >
              <SizableText size={text.label} color="$textSubdued">
                {row.label}
              </SizableText>
              <SizableText size={text.value} color="$text">
                {row.value}
              </SizableText>
            </XStack>
          ))}
        </YStack>
      ) : null}
      {footnote ? (
        <SizableText
          size={text.note}
          color="$textSubdued"
          mt={isSheet ? '$4' : '$3'}
          testID={EarnTotalEarnedTestIDs.footnote}
        >
          {footnote}
        </SizableText>
      ) : null}
    </YStack>
  );
}

/**
 * A position the server is still indexing (status 'syncing') says why its
 * figure stands still instead of opening its periods: on a pointer over it or
 * keyboard focus (D833), in a sheet on a press (P833).
 */
function EarnTotalEarnedSyncingHint({
  children,
  testID,
}: {
  children: ReactNode;
  testID: string;
}) {
  const intl = useIntl();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const syncingText = intl.formatMessage({ id: ETranslations.global_syncing });
  if (isDesktopDesign) {
    return (
      <Tooltip
        placement="bottom-start"
        renderContent={syncingText}
        renderTrigger={
          <Stack
            testID={testID}
            tabIndex={0}
            focusVisibleStyle={{
              outlineColor: '$focusRing',
              outlineWidth: 2,
              outlineStyle: 'solid',
            }}
          >
            {children}
          </Stack>
        }
      />
    );
  }
  return (
    <Popover
      title={intl.formatMessage({
        id: ETranslations.earn_referral_total_earned,
      })}
      open={isOpen}
      onOpenChange={setIsOpen}
      nativePresentation="sheet"
      renderTrigger={
        <Stack
          testID={testID}
          role="button"
          cursor={platformEnv.isNativeAndroid ? undefined : 'pointer'}
          {...buildKeyboardPressProps(open)}
        >
          {children}
        </Stack>
      }
      renderContent={
        <SizableText
          size="$bodyLg"
          px="$5"
          pb="$5"
          testID={EarnTotalEarnedTestIDs.syncingHint}
        >
          {syncingText}
        </SizableText>
      }
    />
  );
}

export type IEarnTotalEarnedWindowProps = {
  /** What is pressed: the Total earned figure with its label */
  children: ReactNode;
  /** Without usable data (no response yet, a failed read) nothing opens */
  data?: IEarnTotalEarnedData;
  /** "Excluding {protocols}", given only when the account holds one */
  footnote?: string;
  /**
   * The position's status is 'syncing': its figure is the server's last one,
   * and a press or a pointer tells why instead of opening the periods
   */
  syncing?: boolean;
  testID?: string;
};

/**
 * Total earned's window, shared by the home, My portfolio and the vault and
 * market pages: the periods (the page's, from EarnEarningsPeriodProvider),
 * the figure for the one picked, what it is made of when it has more than
 * one source, and a footnote. A press opens it and a press outside closes it
 * (D); the phone design opens it as a sheet with its own close (P). Nothing
 * opens while amounts are hidden, or without data to write every period.
 */
export function EarnTotalEarnedWindow({
  children,
  data,
  footnote,
  syncing = false,
  testID = EarnTotalEarnedTestIDs.trigger,
}: IEarnTotalEarnedWindowProps) {
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const { period, setPeriod } = useEarnEarningsPeriod();
  const [isOpen, setIsOpen] = useState(false);
  const usableData = isEarnTotalEarnedDataUsable(data) ? data : undefined;
  const canOpen = Boolean(usableData) && !hideValue && !syncing;
  useEffect(() => {
    if (!canOpen) {
      setIsOpen(false);
    }
  }, [canOpen]);
  const toggle = useCallback(() => setIsOpen((open) => !open), []);
  const close = useCallback(() => setIsOpen(false), []);

  if (syncing) {
    return (
      <EarnTotalEarnedSyncingHint testID={testID}>
        {children}
      </EarnTotalEarnedSyncingHint>
    );
  }
  if (!usableData || !canOpen) {
    return <Stack testID={testID}>{children}</Stack>;
  }
  return (
    <Popover
      title=""
      showHeader={false}
      open={isOpen}
      onOpenChange={setIsOpen}
      placement="bottom-start"
      nativePresentation="sheet"
      floatingPanelProps={{ w: 240 }}
      renderTrigger={
        <Stack
          testID={testID}
          role="button"
          aria-expanded={isOpen}
          cursor={platformEnv.isNativeAndroid ? undefined : 'pointer'}
          {...buildKeyboardPressProps(toggle)}
        >
          {children}
        </Stack>
      }
      renderContent={
        <EarnTotalEarnedContent
          data={usableData}
          period={period}
          onPeriodChange={setPeriod}
          footnote={footnote}
          isSheet={!isDesktopDesign}
          onClose={close}
        />
      }
    />
  );
}
