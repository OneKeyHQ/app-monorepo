import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Button,
  IconButton,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export type IEarnGuideCardArrow = 'up' | 'down' | 'left';

export type IEarnGuideCardAction = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

export type IEarnPhoneGuideCardProps = {
  testID: string;
  title: string;
  body?: string;
  /** The step's place, from 1, among the guide's steps */
  step?: { index: number; total: number };
  primary?: IEarnGuideCardAction;
  onClose: () => void;
  /** The side its pointer is on, toward the control it explains */
  arrow?: IEarnGuideCardArrow;
  /** The pointer's distance from the card's left edge, or its bottom edge for 'left' */
  arrowOffset?: number;
  /** As wide as the row or button it stands over, its pointer in the middle */
  fill?: boolean;
};

// D's card (.dh-cm): 320 wide, its pointer 12 px. P's (.pn-cm) spans the row
// or button it stands over, its pointer in the middle (P456, P459)
export const EARN_GUIDE_CARD_WIDTH = 320;
const ARROW_SIZE = 12;
const ARROW_INSET = -ARROW_SIZE / 2;

// A square turned to a point in the card's ground, the card's border on its
// two outer sides
function GuideArrow({
  side,
  offset,
  isCentered,
}: {
  side: IEarnGuideCardArrow;
  offset: number;
  isCentered: boolean;
}) {
  const border = StyleSheet.hairlineWidth;
  if (side === 'left') {
    return (
      <Stack
        position="absolute"
        left={ARROW_INSET}
        bottom={offset}
        w={ARROW_SIZE}
        h={ARROW_SIZE}
        bg="$bg"
        rotate="45deg"
        borderColor="$borderSubdued"
        borderLeftWidth={border}
        borderBottomWidth={border}
      />
    );
  }
  if (side === 'down') {
    return (
      <Stack
        position="absolute"
        bottom={ARROW_INSET}
        left={isCentered ? '50%' : offset}
        ml={isCentered ? ARROW_INSET : undefined}
        w={ARROW_SIZE}
        h={ARROW_SIZE}
        bg="$bg"
        rotate="45deg"
        borderColor="$borderSubdued"
        borderRightWidth={border}
        borderBottomWidth={border}
      />
    );
  }
  return (
    <Stack
      position="absolute"
      top={ARROW_INSET}
      left={isCentered ? '50%' : offset}
      ml={isCentered ? ARROW_INSET : undefined}
      w={ARROW_SIZE}
      h={ARROW_SIZE}
      bg="$bg"
      rotate="45deg"
      borderColor="$borderSubdued"
      borderLeftWidth={border}
      borderTopWidth={border}
    />
  );
}

// The steps as dots, the current one long, and "2 of 3"
function GuideStepDots({ index, total }: { index: number; total: number }) {
  const intl = useIntl();
  return (
    <XStack ai="center" gap="$2">
      <XStack ai="center" gap="$1" aria-hidden>
        {Array.from({ length: total }, (_, at) => at + 1).map((place) => (
          <Stack
            key={place}
            h={6}
            w={place === index ? 16 : 6}
            borderRadius="$full"
            bg={place <= index ? '$icon' : '$iconDisabled'}
          />
        ))}
      </XStack>
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage(
          { id: ETranslations.tx_confirm_queue_position__desc },
          { current: index, total },
        )}
      </SizableText>
    </XStack>
  );
}

/**
 * The guide's card on D and P (D120 to D172, P456 to P461): one at a time,
 * pinned to the control it explains, its X closing only itself
 */
export function EarnPhoneGuideCard({
  testID,
  title,
  body,
  step,
  primary,
  onClose,
  arrow,
  arrowOffset = 24,
  fill,
}: IEarnPhoneGuideCardProps) {
  const intl = useIntl();
  return (
    <YStack
      testID={testID}
      role="dialog"
      aria-label={title}
      w={fill ? '100%' : EARN_GUIDE_CARD_WIDTH}
      maxWidth="100%"
      p="$4"
      borderRadius="$4"
      borderCurve="continuous"
      bg="$bg"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      elevation={20}
    >
      {arrow ? (
        <GuideArrow
          side={arrow}
          offset={arrowOffset}
          isCentered={Boolean(fill)}
        />
      ) : null}
      <SizableText size="$headingMd" pr="$7">
        {title}
      </SizableText>
      {body ? (
        <SizableText mt="$1" size="$bodyMd" color="$textSubdued">
          {body}
        </SizableText>
      ) : null}
      {step || primary ? (
        <XStack mt="$4" minHeight="$8" ai="center" jc="space-between" gap="$3">
          {step ? (
            <GuideStepDots index={step.index} total={step.total} />
          ) : (
            <Stack />
          )}
          {primary ? (
            <Button
              testID={`${testID}-primary`}
              size="small"
              variant="primary"
              loading={primary.loading}
              disabled={primary.disabled}
              onPress={primary.onPress}
            >
              {primary.label}
            </Button>
          ) : null}
        </XStack>
      ) : null}
      <Stack position="absolute" top="$2" right="$2">
        <IconButton
          testID={`${testID}-close`}
          size="small"
          variant="tertiary"
          icon="CrossedSmallOutline"
          aria-label={intl.formatMessage({ id: ETranslations.global_close })}
          onPress={onClose}
        />
      </Stack>
    </YStack>
  );
}

/**
 * The guide's first card, on the Trending USDC row (D120, P456): Earn opens
 * the Earn window at the first step not yet true; without a wallet it
 * connects one (D127, P463). X folds the guide into the pill or bar
 */
export function EarnGuideEntryCard({
  hasWallet,
  arrow,
  arrowOffset,
  fill,
  onEarn,
  onConnectWallet,
  onClose,
}: {
  hasWallet: boolean;
  arrow?: IEarnGuideCardArrow;
  arrowOffset?: number;
  fill?: boolean;
  onEarn: () => void;
  onConnectWallet: () => void;
  onClose: () => void;
}) {
  const intl = useIntl();
  return (
    <EarnPhoneGuideCard
      testID="earn-guide-entry"
      title={intl.formatMessage({
        id: ETranslations.wallet_defi_portfolio_empty_cta,
      })}
      // Interim until earn_guide_entry__desc ('Morpho pays {apy} APY on USDC
      // on Base.') lands
      body={intl.formatMessage({
        id: hasWallet
          ? ETranslations.earn_guide_vault_body__desc
          : ETranslations.earn_guide_connect__desc,
      })}
      primary={
        hasWallet
          ? {
              label: intl.formatMessage({ id: ETranslations.earn_title }),
              onPress: onEarn,
            }
          : {
              label: intl.formatMessage({
                id: ETranslations.global_connect_wallet,
              }),
              onPress: onConnectWallet,
            }
      }
      onClose={onClose}
      arrow={arrow}
      arrowOffset={arrowOffset}
      fill={fill}
    />
  );
}
