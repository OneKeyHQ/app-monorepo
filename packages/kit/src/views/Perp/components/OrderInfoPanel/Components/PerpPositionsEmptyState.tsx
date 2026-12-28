import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  Illustration,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { MobileTradingTabEmptyContent } from '@onekeyhq/kit/src/components/MobileTradingTabEmpty';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useShowDepositWithdrawModal } from '../../../hooks/useShowDepositWithdrawModal';
import { useShowGuide } from '../../../hooks/useShowGuide';
import { PerpTestIDs } from '../../../testIDs';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../../../utils/mobileLayoutTrace';
import { PerpGuidePopover } from '../../Guide/PerpGuidePopover';

import type { LayoutChangeEvent } from 'react-native';

function ActionButton({
  label,
  icon,
  width,
  height,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  icon: 'DownloadOutline' | 'BookOpenOutline';
  width: number;
  height: number;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Button
      testID={testID}
      width={width}
      borderRadius="$full"
      size="small"
      h={height}
      px="$3"
      variant="secondary"
      onPress={onPress}
      disabled={disabled}
      childrenAsText={false}
    >
      <XStack gap="$1.5" alignItems="center">
        <Icon name={icon} size="$4" />
        <SizableText size="$bodySmMedium">{label}</SizableText>
      </XStack>
    </Button>
  );
}

export function PerpPositionsEmptyState({ isMobile }: { isMobile?: boolean }) {
  const intl = useIntl();
  const layoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  const { gtMd } = useMedia();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('positions');
  const { showGuide } = useShowGuide();
  const [activeAccount] = usePerpsActiveAccountAtom();

  const buttonWidth = isMobile ? 136 : 132;
  const buttonHeight = isMobile ? 32 : 28;
  const hasAccountAddress = Boolean(activeAccount?.accountAddress);
  const useGuidePopover = gtMd;

  const handleTraceLayout = useCallback(
    (name: string, event: LayoutChangeEvent) => {
      if (!isMobile) {
        return;
      }
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (
        isPerpsMobileLayoutTraceRectChanged(layoutRectsRef.current[name], rect)
      ) {
        tracePerpsMobileLayout(`positionsEmpty.${name}.layout`, {
          rect,
          isMobile,
          hasAccountAddress,
          useGuidePopover,
          buttonWidth,
          buttonHeight,
        });
        layoutRectsRef.current[name] = rect;
      }
    },
    [buttonHeight, buttonWidth, hasAccountAddress, isMobile, useGuidePopover],
  );

  useEffect(() => {
    if (!isMobile) {
      return;
    }
    tracePerpsMobileLayout('positionsEmpty.state', {
      isMobile,
      hasAccountAddress,
      useGuidePopover,
      buttonWidth,
      buttonHeight,
    });
  }, [buttonHeight, buttonWidth, hasAccountAddress, isMobile, useGuidePopover]);

  const guideLabel = intl.formatMessage({
    id: ETranslations.perp_guide_title,
  });
  const guideButton = (
    <ActionButton
      testID={PerpTestIDs.PositionsEmptyGuideButton}
      width={buttonWidth}
      height={buttonHeight}
      icon="BookOpenOutline"
      label={guideLabel}
      onPress={useGuidePopover ? undefined : showGuide}
    />
  );

  const title = intl.formatMessage({ id: ETranslations.perp_position_empty });

  return (
    <YStack
      flex={1}
      justifyContent={isMobile ? 'center' : 'flex-start'}
      alignItems="center"
      px="$5"
      py="$6"
      onLayout={(event) => handleTraceLayout('root', event)}
    >
      <YStack
        width="100%"
        maxWidth={isMobile ? 320 : 420}
        gap="$3"
        alignItems="center"
        onLayout={(event) => handleTraceLayout('content', event)}
      >
        {isMobile ? (
          <MobileTradingTabEmptyContent title={title} />
        ) : (
          <>
            <Illustration name="Orders" size={100} mb={-24} />
            <SizableText
              size="$headingSm"
              color="$text"
              textAlign="center"
              maxWidth={360}
            >
              {title}
            </SizableText>
          </>
        )}

        <XStack
          gap="$2"
          flexDirection="row"
          alignItems="center"
          justifyContent="center"
          onLayout={(event) => handleTraceLayout('actions', event)}
        >
          <ActionButton
            testID={PerpTestIDs.PositionsEmptyDepositButton}
            width={buttonWidth}
            icon="DownloadOutline"
            height={buttonHeight}
            label={intl.formatMessage({
              id: ETranslations.perp_trade_deposit,
            })}
            onPress={() => void showDepositWithdrawModal('deposit')}
            disabled={!hasAccountAddress || isDepositDisabled}
          />
          {useGuidePopover ? (
            <YStack width={buttonWidth}>
              <PerpGuidePopover renderTrigger={guideButton} />
            </YStack>
          ) : (
            guideButton
          )}
        </XStack>
      </YStack>
    </YStack>
  );
}
