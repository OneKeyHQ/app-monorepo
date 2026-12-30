import { Fragment, useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  NumberSizeableText,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  type IStakeTaskProgressStep,
  StakeTaskProgress,
} from '../components/StakeProgress';

import type { TUSDaiFundingRoute } from './types';
import type { LayoutChangeEvent } from 'react-native';

export function estimateUSDaiSingleRowMinWidth(
  steps: readonly IStakeTaskProgressStep[],
): number {
  if (!steps.length) return 0;
  // Per-step mark (20pt) + mark-to-label gap (6pt) = 26pt;
  // Per-connector min track (16pt) + two outer gaps (16pt) = 32pt.
  let labelWidth = 0;
  for (const step of steps) {
    for (const ch of step.label) {
      const code = ch.codePointAt(0) ?? 0;
      labelWidth += code >= 0x2e_80 ? 14 : 6.78;
    }
  }
  return Math.ceil(
    steps.length * 26 + Math.max(0, steps.length - 1) * 32 + labelWidth,
  );
}

export function USDaiStepProgress({
  steps,
}: {
  steps: IStakeTaskProgressStep[];
}) {
  const media = useMedia();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0) {
      setMeasuredWidth((prev) => (prev === next ? prev : next));
    }
  }, []);

  if (steps.length <= 1) return null;

  const fallbackWidth = media.gtMd ? 380 : 300;
  const availableWidth = measuredWidth > 0 ? measuredWidth : fallbackWidth;
  const requiredWidth = estimateUSDaiSingleRowMinWidth(steps);
  const isCompact = steps.length > 3 || availableWidth < requiredWidth;

  if (!isCompact) {
    return (
      <YStack testID="usdai-step-progress" minWidth={0} onLayout={handleLayout}>
        <StakeTaskProgress steps={steps} />
      </YStack>
    );
  }

  const firstPendingIndex = steps.findIndex(
    (step) => step.status !== 'completed',
  );
  const activeIndex =
    firstPendingIndex >= 0 ? firstPendingIndex : steps.length - 1;
  const activeStep = steps[activeIndex];

  let activeMark = (
    <Stack
      w={16}
      h={16}
      borderRadius="$full"
      borderWidth={2}
      borderColor="$iconSubdued"
      flexShrink={0}
    />
  );
  if (activeStep.status === 'completed') {
    activeMark = <Icon name="CheckRadioSolid" size="$4" color="$iconSuccess" />;
  } else if (activeStep.isRunning) {
    activeMark = <Spinner size="small" color="$iconSubdued" scale={0.75} />;
  }

  return (
    <YStack
      testID="usdai-step-progress"
      gap="$1.5"
      minWidth={0}
      onLayout={handleLayout}
    >
      <XStack ai="center" jc="space-between" gap="$2" minWidth={0}>
        <XStack ai="center" gap="$1.5" flex={1} minWidth={0}>
          {activeMark}
          <SizableText
            testID="usdai-step-active-label"
            size="$bodyMdMedium"
            color="$text"
            numberOfLines={1}
            flexShrink={1}
          >
            {activeStep.label}
          </SizableText>
        </XStack>
        <SizableText
          testID="usdai-step-counter"
          size="$bodySmMedium"
          color="$textSubdued"
          flexShrink={0}
        >
          {`${activeIndex + 1}/${steps.length}`}
        </SizableText>
      </XStack>
      <XStack
        testID="usdai-step-trail"
        flexWrap="wrap"
        ai="center"
        rowGap="$1"
        columnGap="$1.5"
        minWidth={0}
      >
        {steps.map((step, index) => {
          let stepColor: '$text' | '$textSuccess' | '$textSubdued' =
            '$textSubdued';
          if (step.status === 'completed') {
            stepColor = '$textSuccess';
          } else if (index === activeIndex) {
            stepColor = '$text';
          }
          const arrowColor =
            index > 0 && steps[index - 1].status === 'completed'
              ? '$textSuccess'
              : '$textDisabled';
          return (
            <Fragment key={step.id}>
              {index > 0 ? (
                <SizableText size="$bodySm" color={arrowColor}>
                  →
                </SizableText>
              ) : null}
              <SizableText
                testID={`earn-task-step-${step.id}-${step.status}`}
                size={index === activeIndex ? '$bodySmMedium' : '$bodySm'}
                color={stepColor}
              >
                {step.label}
              </SizableText>
            </Fragment>
          );
        })}
      </XStack>
    </YStack>
  );
}

export function USDaiNetworkFees({
  swapFee,
  currency,
  route,
  needsSwapApproval,
  needsContinuationApproval = true,
  resumeFrom,
  mintLabel,
}: {
  swapFee?: number;
  currency: string;
  route: TUSDaiFundingRoute;
  needsSwapApproval: boolean;
  needsContinuationApproval?: boolean;
  resumeFrom?: 'PYUSD' | 'USDai' | 'stake';
  mintLabel: string;
}) {
  const intl = useIntl();
  const additionalSteps: string[] = [];
  if (resumeFrom !== 'stake') {
    if (
      (route === 'route_c_pyusd_mint' && needsContinuationApproval) ||
      (!resumeFrom && needsSwapApproval)
    )
      additionalSteps.push(
        intl.formatMessage({ id: ETranslations.global_approve }),
      );
    if (route === 'route_c_pyusd_mint') {
      if (resumeFrom !== 'USDai') additionalSteps.push(mintLabel);
      additionalSteps.push(
        intl.formatMessage({ id: ETranslations.earn_deposit }),
      );
    }
  }

  return (
    <>
      {!resumeFrom ? (
        <XStack ai="center" jc="space-between" gap="$2" flexWrap="wrap">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_swap })} ·{' '}
            {intl.formatMessage({ id: ETranslations.global_est_network_fee })}
          </SizableText>
          {swapFee !== undefined ? (
            <NumberSizeableText
              size="$bodyMdMedium"
              color="$text"
              formatter="value"
              formatterOptions={{ currency }}
            >
              {swapFee.toString()}
            </NumberSizeableText>
          ) : (
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              –
            </SizableText>
          )}
        </XStack>
      ) : null}
      {additionalSteps.length ? (
        <SizableText
          testID="usdai-additional-fees"
          size="$bodySm"
          color="$textSubdued"
        >
          {additionalSteps.join(' · ')} ·{' '}
          {intl.formatMessage({
            id: ETranslations.tx_confirm_fee_unavailable__title,
          })}
        </SizableText>
      ) : null}
    </>
  );
}
