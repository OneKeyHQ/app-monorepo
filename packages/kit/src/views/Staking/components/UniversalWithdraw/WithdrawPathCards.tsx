import type { ReactNode } from 'react';

import {
  Button,
  Icon,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import { buildKeyboardPressProps } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable';
import { EClaimType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnText,
  IEarnTokenInfo,
  IEarnTransactionTip,
  IEarnWithdrawType,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { EarnActionIcon } from '../ProtocolDetails/EarnActionIcon';
import { EarnText } from '../ProtocolDetails/EarnText';

import { WithdrawFormLine, getWithdrawLineColor } from './WithdrawFormLine';

export type IWithdrawPathBox = {
  title: IEarnText;
  description: IEarnText;
  subtitle?: IEarnText;
  subtitleDescription?: IEarnText;
  withdrawType?: IEarnWithdrawType;
  disabled?: boolean;
  tip?: IEarnTransactionTip;
};

function WithdrawPathRow({
  box,
  index,
  isSelected,
  isDisabled,
  action,
  tip,
  isHeld,
  onSelect,
}: {
  box: IWithdrawPathBox;
  index: number;
  isSelected: boolean;
  isDisabled: boolean;
  // The row's Cancel withdrawal, Claim or the tip's Detail
  action?: ReactNode;
  // The way's own tip, written under its name
  tip?: IEarnTransactionTip;
  // A way that can't be picked until its claim is made: Claim takes the
  // place of the fee and the radio (D252, P263)
  isHeld: boolean;
  onSelect: (index: number) => void;
}) {
  const handlePress = () => onSelect(index);
  return (
    <XStack
      ai="center"
      bg={isSelected ? '$bgActive' : '$bgSubdued'}
      borderRadius="$3"
      borderCurve="continuous"
    >
      <YStack
        testID={`earn-withdraw-path-${box.withdrawType ?? index}`}
        role="radio"
        aria-checked={isSelected}
        aria-disabled={isDisabled}
        flex={1}
        minWidth={0}
        minHeight={64}
        jc="center"
        pl="$4"
        pr="$3"
        py="$3"
        userSelect="none"
        cursor={isDisabled ? 'not-allowed' : 'pointer'}
        opacity={box.disabled ? 0.5 : 1}
        hoverStyle={!isDisabled && !isSelected ? { bg: '$bgHover' } : undefined}
        pressStyle={!isDisabled ? { bg: '$bgActive' } : undefined}
        onPress={isDisabled ? undefined : handlePress}
        {...(isDisabled ? undefined : buildKeyboardPressProps(handlePress))}
      >
        <XStack ai="center" gap="$3">
          <YStack flex={1} minWidth={0} gap="$1">
            <SizableText size="$bodyMdMedium">{box.title.text}</SizableText>
            {box.subtitle?.text ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {box.subtitle.text}
              </SizableText>
            ) : null}
            {tip ? (
              <EarnText
                text={tip.text}
                size="$bodySm"
                color={getWithdrawLineColor(tip.type)}
              />
            ) : null}
            {tip?.description ? (
              <EarnText
                text={tip.description}
                size="$bodySm"
                color="$textSubdued"
              />
            ) : null}
          </YStack>
          {!isHeld && box.subtitleDescription?.text ? (
            <SizableText
              size="$bodySm"
              color={box.subtitleDescription.color || '$textSubdued'}
              flexShrink={1}
              maxWidth="50%"
              textAlign="right"
            >
              {box.subtitleDescription.text}
            </SizableText>
          ) : null}
          {!action || !box.disabled ? (
            <Icon
              name={
                isSelected ? 'CheckRadioSolid' : 'CirclePlaceholderOnOutline'
              }
              color={isSelected ? '$iconSuccess' : '$iconSubdued'}
              size="$5"
              flexShrink={0}
            />
          ) : null}
        </XStack>
      </YStack>
      {action ? (
        <XStack pr="$3" flexShrink={0}>
          {action}
        </XStack>
      ) : null}
    </XStack>
  );
}

export function WithdrawPathCards({
  boxes,
  selectedIndex,
  onSelect,
  disabled,
  renderInlineAction,
  hasInlineClaim,
}: {
  boxes: IWithdrawPathBox[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  disabled: boolean;
  renderInlineAction: (box: IWithdrawPathBox, index: number) => ReactNode;
  hasInlineClaim: (box: IWithdrawPathBox) => boolean;
}) {
  return (
    <YStack role="radiogroup" gap="$2">
      {boxes.map((box, index) => {
        const action = renderInlineAction(box, index);
        const isSelected = index === selectedIndex;
        // A way's tip is written in its row, never in a page banner (WD-02):
        // beside its own action, on the way picked, and on a way that can't
        // be picked, to say why
        const tip =
          box.tip?.text?.text?.trim() && (action || isSelected || box.disabled)
            ? box.tip
            : undefined;
        return (
          <WithdrawPathRow
            key={`${box.withdrawType ?? ''}-${index}`}
            box={box}
            index={index}
            isSelected={isSelected}
            isDisabled={Boolean(box.disabled || disabled)}
            action={action}
            tip={tip}
            isHeld={Boolean(action && box.disabled && hasInlineClaim(box))}
            onSelect={onSelect}
          />
        );
      })}
    </YStack>
  );
}

export function LegacyWithdrawPathCards({
  boxes,
  selectedIndex,
  onSelect,
  disabled,
}: {
  boxes: IWithdrawPathBox[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  disabled?: boolean;
}) {
  return (
    <XStack role="radiogroup" gap="$2" flexWrap="wrap">
      {boxes.map((box, index) => {
        const isSelected = index === selectedIndex;
        const isDisabled = Boolean(box.disabled) || Boolean(disabled);
        const handlePress = () => {
          if (!isDisabled) {
            onSelect(index);
          }
        };
        return (
          <YStack
            key={`${box.withdrawType ?? ''}-${index}`}
            testID={`earn-withdraw-path-${box.withdrawType ?? index}`}
            role="radio"
            aria-checked={isSelected}
            aria-disabled={isDisabled}
            flexGrow={1}
            flexBasis={0}
            minWidth="$36"
            gap="$1"
            pl="$3"
            pr="$2"
            py="$3"
            bg={isSelected ? '$bgActive' : '$bgSubdued'}
            borderRadius="$3"
            borderCurve="continuous"
            userSelect="none"
            cursor={isDisabled ? 'not-allowed' : 'pointer'}
            opacity={box.disabled ? 0.5 : 1}
            hoverStyle={
              !isDisabled && !isSelected ? { bg: '$bgHover' } : undefined
            }
            pressStyle={!isDisabled ? { bg: '$bgActive' } : undefined}
            onPress={isDisabled ? undefined : handlePress}
            {...(isDisabled ? undefined : buildKeyboardPressProps(handlePress))}
          >
            <XStack ai="center" gap="$0.5">
              <SizableText size="$bodyMdMedium" flex={1}>
                {box.title.text}
              </SizableText>
              <Icon
                name={
                  isSelected ? 'CheckRadioSolid' : 'CirclePlaceholderOnOutline'
                }
                color={isSelected ? '$iconSuccess' : '$iconSubdued'}
                size="$4"
                flexShrink={0}
              />
            </XStack>
            {box.subtitle?.text ? (
              <SizableText size="$bodySm" color="$textSubdued">
                {box.subtitle.text}
              </SizableText>
            ) : null}
            {box.subtitleDescription?.text ? (
              <SizableText
                size="$bodySm"
                color={box.subtitleDescription.color || '$textSubdued'}
              >
                {box.subtitleDescription.text}
              </SizableText>
            ) : null}
          </YStack>
        );
      })}
    </XStack>
  );
}

export function LegacyWithdrawPathCardsPlaceholder({
  boxes,
}: {
  boxes: IWithdrawPathBox[];
}) {
  return (
    <XStack
      testID="earn-withdraw-ways-placeholder"
      gap="$2"
      flexWrap="wrap"
      flexDirection="row"
      aria-hidden
    >
      {boxes.map((box, index) => (
        <YStack
          key={index}
          flexGrow={1}
          flexBasis={0}
          minWidth="$36"
          gap="$1"
          pl="$3"
          pr="$2"
          py="$3"
          bg="$bgSubdued"
          borderRadius="$3"
          borderCurve="continuous"
        >
          <YStack h="$5" jc="center">
            <Skeleton w={96} h="$3" borderRadius="$1" />
          </YStack>
          {box.subtitle?.text ? (
            <YStack h="$4" jc="center">
              <Skeleton w={72} h="$2.5" borderRadius="$1" />
            </YStack>
          ) : null}
          {box.subtitleDescription?.text ? (
            <YStack h="$4" jc="center">
              <Skeleton w={112} h="$2.5" borderRadius="$1" />
            </YStack>
          ) : null}
        </YStack>
      ))}
    </XStack>
  );
}

export function WithdrawPathCardsPlaceholder({
  boxes,
}: {
  boxes: IWithdrawPathBox[];
}) {
  return (
    <YStack testID="earn-withdraw-ways-placeholder" gap="$2" aria-hidden>
      {boxes.map((box, index) => (
        <YStack
          key={index}
          minHeight={64}
          jc="center"
          pl="$4"
          pr="$3"
          py="$3"
          bg="$bgSubdued"
          borderRadius="$3"
          borderCurve="continuous"
        >
          <XStack ai="center" gap="$3">
            <YStack flex={1} minWidth={0} gap="$1">
              <YStack h="$5" jc="center">
                <Skeleton w={96} maxWidth="100%" h="$3" borderRadius="$1" />
              </YStack>
              {box.subtitle?.text ? (
                <YStack h="$4" jc="center">
                  <Skeleton w={72} maxWidth="100%" h="$2.5" borderRadius="$1" />
                </YStack>
              ) : null}
            </YStack>
            {box.subtitleDescription?.text ? (
              <Skeleton w={112} maxWidth="50%" h="$2.5" borderRadius="$1" />
            ) : null}
            <Stack w="$5" h="$5" />
          </XStack>
        </YStack>
      ))}
    </YStack>
  );
}

export function getClaimTipButton(tip?: IEarnTransactionTip) {
  const button = tip?.button;
  return tip?.text && button?.type === EClaimType.Claim && button.data
    ? { tip, button, data: button.data }
    : undefined;
}

export function WithdrawPathClaim({
  tip,
  protocolInfo,
  tokenInfo,
  isLocked,
  isClaimPending,
  onClaimed,
  onClaimSubmitted,
  placement,
  testID,
  lineTestID,
  hitSlop,
}: {
  tip?: IEarnTransactionTip;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  isLocked: boolean;
  isClaimPending?: boolean;
  onClaimed: () => void;
  onClaimSubmitted?: (info: {
    txid: string;
    accountId: string;
    networkId: string;
    expectedAccountAddress?: string;
  }) => void;
  // In a way's row, or as a line of its own for a single way (WD-16)
  placement: 'row' | 'line';
  testID?: string;
  lineTestID?: string;
  // The phone design's touch area for the small button
  hitSlop?: IButtonProps['hitSlop'];
}) {
  const claim = getClaimTipButton(tip);
  if (!claim || !protocolInfo || !tokenInfo) return null;
  const { button, data } = claim;
  return (
    <EarnActionIcon
      actionIcon={button}
      protocolInfo={{ ...protocolInfo, claimable: data.balance }}
      tokenInfo={tokenInfo}
      token={data.token.info}
      onActionSuccess={onClaimed}
      onClaimSubmitted={onClaimSubmitted}
      trigger={({ onPress, disabled, loading }) => {
        // Claim always shows where it belongs: held by the server, the form's
        // lock or a claim on its way, it stays, disabled or spinning (P0R-4)
        const busy = Boolean(loading || isClaimPending);
        const blocked = Boolean(disabled || isLocked || isClaimPending);
        const claimButton = (
          <Button
            testID={testID}
            size="small"
            variant="tertiary"
            hitSlop={hitSlop}
            disabled={blocked}
            loading={busy}
            onPress={blocked ? undefined : onPress}
          >
            {button.text.text}
          </Button>
        );
        return placement === 'row' ? (
          claimButton
        ) : (
          <WithdrawFormLine
            testID={lineTestID}
            type={claim.tip.type}
            text={claim.tip.text}
            description={claim.tip.description}
            action={claimButton}
          />
        );
      }}
    />
  );
}
