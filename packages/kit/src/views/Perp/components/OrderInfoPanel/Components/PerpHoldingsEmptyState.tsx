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
import { PerpGuidePopover } from '../../Guide/PerpGuidePopover';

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

export function PerpHoldingsEmptyState({ isMobile }: { isMobile?: boolean }) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('holdings');
  const { showGuide } = useShowGuide();
  const [activeAccount] = usePerpsActiveAccountAtom();

  const buttonWidth = isMobile ? 136 : 132;
  const buttonHeight = isMobile ? 32 : 28;
  const hasAccountAddress = Boolean(activeAccount?.accountAddress);
  const useGuidePopover = gtMd;
  const helpCenterLabel = intl.formatMessage({
    id: ETranslations.perp_guide_title,
  });
  const helpCenterButton = (
    <ActionButton
      testID={PerpTestIDs.HoldingsEmptyGuideButton}
      width={buttonWidth}
      height={buttonHeight}
      icon="BookOpenOutline"
      label={helpCenterLabel}
      onPress={useGuidePopover ? undefined : showGuide}
    />
  );

  const title = intl.formatMessage({
    id: ETranslations.perp_holdings_empty_message,
  });

  return (
    <YStack
      flex={1}
      justifyContent={isMobile ? 'center' : 'flex-start'}
      alignItems="center"
      px="$5"
      py="$6"
    >
      <YStack
        width="100%"
        maxWidth={isMobile ? 320 : 420}
        gap="$3"
        alignItems="center"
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
        >
          <ActionButton
            testID={PerpTestIDs.HoldingsEmptyDepositButton}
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
              <PerpGuidePopover renderTrigger={helpCenterButton} />
            </YStack>
          ) : (
            helpCenterButton
          )}
        </XStack>
      </YStack>
    </YStack>
  );
}
