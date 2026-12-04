import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  ScrollView,
  SegmentControl,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISegmentControlProps, IXStackProps } from '@onekeyhq/components';
import { TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';

import { MARKET_SIMPLE_CHART_RANGE_LABEL_IDS } from './marketSimpleChartConstants';

import type {
  IStockSimpleChartRange,
  TOKEN_SIMPLE_CHART_RANGES,
} from '../../components/StockSimpleChart';

const MOBILE_SIMPLE_CHART_HEIGHT = 280;

const RANGE_ROW_STYLE = {
  flexGrow: 1,
  alignItems: 'center',
} as const;

export type IMobileSimpleChartRange =
  (typeof TOKEN_SIMPLE_CHART_RANGES)[number];

export function MobileSimpleChartFrame<TRange extends IStockSimpleChartRange>({
  range,
  onRangeChange,
  chartRanges,
  height,
  modeControl,
  children,
  testID = 'market-mobile-simple-chart',
  controlsPaddingHorizontal = 8,
  segmentControlStyle,
  segmentLabelMinWidth,
}: {
  range: TRange;
  onRangeChange: (range: TRange) => void;
  chartRanges: readonly TRange[];
  height?: number;
  modeControl: ReactNode;
  children: ReactNode;
  testID?: string;
  controlsPaddingHorizontal?: IXStackProps['px'];
  segmentControlStyle?: Pick<
    ISegmentControlProps,
    'h' | 'slotBackgroundColor' | 'segmentControlItemStyleProps'
  >;
  segmentLabelMinWidth?: number;
}) {
  const intl = useIntl();

  const chartHeight =
    height === undefined
      ? MOBILE_SIMPLE_CHART_HEIGHT
      : Math.max(0, height - TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT);

  return (
    <YStack width="100%" testID={testID}>
      <XStack
        h={TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT}
        px={controlsPaddingHorizontal}
        gap="$2"
        alignItems="center"
        width="100%"
      >
        <ScrollView
          horizontal
          flex={1}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={RANGE_ROW_STYLE}
        >
          <SegmentControl
            testID={`${testID}-range-selector`}
            h={26}
            value={range}
            onChange={(value) => {
              const selectedRange = chartRanges.find((item) => item === value);
              if (selectedRange !== undefined) {
                onRangeChange(selectedRange);
              }
            }}
            options={chartRanges.map((item) => ({
              label: (
                <SizableText
                  size="$bodySmMedium"
                  minWidth={segmentLabelMinWidth}
                  textAlign={
                    segmentLabelMinWidth === undefined ? undefined : 'center'
                  }
                  color={range === item ? '$text' : '$textSubdued'}
                  numberOfLines={1}
                >
                  {intl.formatMessage({
                    id: MARKET_SIMPLE_CHART_RANGE_LABEL_IDS[item],
                  })}
                </SizableText>
              ),
              value: item,
              testID: `${testID}-range-${item}`,
            }))}
            segmentControlItemStyleProps={{
              px: '$2',
              py: '$0',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            {...segmentControlStyle}
          />
        </ScrollView>
        {modeControl}
      </XStack>
      <Stack height={chartHeight} width="100%">
        {children}
      </Stack>
    </YStack>
  );
}
