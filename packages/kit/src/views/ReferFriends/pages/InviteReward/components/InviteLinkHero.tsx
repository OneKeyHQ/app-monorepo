import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  Icon,
  IconButton,
  NATIVE_HIT_SLOP,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import {
  getReferralShareCopy,
  showReferralShareDialog,
} from '@onekeyhq/kit/src/views/ReferFriends/components/ReferralShare';
import { useNavigateToYourReferred } from '@onekeyhq/kit/src/views/ReferFriends/pages/YourReferred/hooks';
import {
  formatInviteUrlForDisplay,
  splitInviteUrlAtCode,
} from '@onekeyhq/kit/src/views/ReferFriends/utils/inviteUrlUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { CompactFieldRow } from '../../../components/CompactFieldRow';
import { ReferFriendsTestIDs } from '../../../testIDs';

import { CardTitleLink } from './CardTitleLink';
import { RateLineTrigger } from './InviteValueLine';
import { useReferralCodeCard } from './ReferralCodeCard/hooks/useReferralCodeCard';
import { ReferralLinkDropdown } from './ReferralLinkDropdown';
import {
  COMPACT_ROW_BLEED_PROPS,
  INVITE_CARD_BORDER_COLOR,
  POINTER_ROW_BLEED_PROPS,
  PRESSABLE_SURFACE_PROPS,
} from './useInviteCardStyle';

import type { IInviteValueSummaryResult } from './InviteValueLine';
import type { IInviteCardStyle } from './useInviteCardStyle';
import type { LayoutChangeEvent } from 'react-native';

const CODE_LINE_TOUCH_PROPS = platformEnv.isNative
  ? { pb: 20, mb: -20 }
  : { py: 2, my: -2 };
// On pointer layouts the code label's hover surface stops 2px under its
// text, where the code line's begins, so the two never overlap.
const CODE_LABEL_POINTER_PROPS = platformEnv.isNative
  ? null
  : { pb: 2, mb: -2 };

// Room for a letter and an ellipsis.
const MIN_URL_HEAD_WIDTH = 16;

// A code has no break points of its own; on web it wraps anywhere, as it
// does on native.
const CODE_WRAP_STYLE = platformEnv.isNative
  ? undefined
  : ({ wordBreak: 'break-all' } as const);

// OK-68820: the code ends the link and is what people check, so it stays
// whole; the domain before it truncates instead. A code wider than the whole
// line still truncates at its end.
function InviteUrlText({
  displayUrl,
  inviteCode,
  size,
}: {
  displayUrl: string;
  inviteCode: string;
  size: ISizableTextProps['size'];
}) {
  const { head, tail } = splitInviteUrlAtCode(displayUrl, inviteCode);
  // A code wider than the line squeezes the head to a sliver, where the text
  // engine still draws a letter or two; below an ellipsis' room it is hidden.
  const [isHeadTooNarrow, setIsHeadTooNarrow] = useState(false);
  const handleHeadLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    setIsHeadTooNarrow(nativeEvent.layout.width < MIN_URL_HEAD_WIDTH);
  }, []);
  return (
    <XStack flexShrink={1} minWidth={0}>
      {/* Right-aligned so a truncated head leaves its spare width on the
          left, keeping the ellipsis against the code. */}
      <Stack
        flexShrink={1}
        minWidth={0}
        overflow="hidden"
        opacity={tail && isHeadTooNarrow ? 0 : 1}
        onLayout={tail ? handleHeadLayout : undefined}
      >
        <SizableText size={size} numberOfLines={1} textAlign="right">
          {head}
        </SizableText>
      </Stack>
      {tail ? (
        <SizableText
          size={size}
          numberOfLines={1}
          flexShrink={0}
          maxWidth="100%"
        >
          {tail}
        </SizableText>
      ) : null}
    </XStack>
  );
}

function InviteLinkField({
  inviteUrl,
  displayUrl,
  inviteCode,
  trailing,
}: {
  inviteUrl: string;
  displayUrl: string;
  inviteCode: string;
  trailing?: ReactNode;
}) {
  return (
    <XStack
      // Without its own actions it shares a row with the share button; with
      // them it stands alone in the card's column, where flex would stretch
      // its height instead.
      flex={trailing ? undefined : 1}
      // Lets a long link truncate on web instead of widening the row.
      minWidth={0}
      minHeight={trailing ? 48 : 44}
      ai="center"
      gap="$2"
      pl={trailing ? '$4' : '$3'}
      pr={trailing ? '$1' : '$3'}
      // A pill field matches the pill button it hosts. $bgStrong reads on
      // the card in both themes; $bgSubdued matches the dark card.
      borderRadius={trailing ? '$full' : '$2'}
      bg="$bgStrong"
    >
      {/* The more-links menu sits right after the link it switches, the
          actions at the far end. */}
      <InviteUrlText
        displayUrl={displayUrl}
        inviteCode={inviteCode}
        size="$bodyLg"
      />
      <ReferralLinkDropdown inviteUrl={inviteUrl} />
      <Stack flex={1} />
      {trailing}
    </XStack>
  );
}

function InviteLinkActions({
  inviteUrl,
  displayUrl,
  inviteCode,
  copyLabel,
  copyLink,
  shareLabel,
  shareButton,
  onShareCard,
}: {
  inviteUrl: string;
  displayUrl: string;
  inviteCode: string;
  copyLabel: string;
  copyLink: () => void;
  shareLabel: string;
  shareButton: ReactNode;
  // Opens the share card (image, X, Telegram); desktop and web only, where
  // there is no page footer to hold it. It sits in the field beside Copy,
  // so the row reads as one link with its two actions.
  onShareCard: () => void;
}) {
  const linkField = (
    <InviteLinkField
      inviteUrl={inviteUrl}
      displayUrl={displayUrl}
      inviteCode={inviteCode}
    />
  );
  // Native pins sharing to the page footer, so the hero keeps only the link
  // field and share.
  if (platformEnv.isNative) {
    return (
      <XStack ai="center" gap="$2">
        {linkField}
        {shareButton}
      </XStack>
    );
  }
  const copyButton = (
    <Button
      variant="primary"
      size="medium"
      onPress={copyLink}
      testID={ReferFriendsTestIDs.copyLinkBtn}
    >
      {copyLabel}
    </Button>
  );

  return (
    <InviteLinkField
      inviteUrl={inviteUrl}
      displayUrl={displayUrl}
      inviteCode={inviteCode}
      trailing={
        <XStack ai="center" gap="$3">
          <IconButton
            testID={ReferFriendsTestIDs.inviteShareCardBtn}
            variant="tertiary"
            icon="ShareOutline"
            title={shareLabel}
            onPress={onShareCard}
          />
          {copyButton}
        </XStack>
      }
    />
  );
}

// Pointer layouts only; compact layouts use InviteCompactCard.
export function InviteLinkHero({
  inviteUrl,
  inviteCode,
  onManageCodes,
  valueSummary,
}: {
  inviteUrl: string;
  inviteCode: string;
  onManageCodes: () => void;
  valueSummary: IInviteValueSummaryResult;
}) {
  const intl = useIntl();
  const navigateToYourReferred = useNavigateToYourReferred();
  const { handleCopy, copyLink, handleShare, inviteCodeUrl } =
    useReferralCodeCard({
      inviteUrl,
      inviteCode,
    });
  const inviteeRate = valueSummary.summary?.friendRate;
  const openShareCard = useCallback(() => {
    showReferralShareDialog({
      copy: getReferralShareCopy(intl, inviteeRate),
      inviteCode,
      inviteUrl,
      displayUrl: formatInviteUrlForDisplay(inviteUrl),
    });
  }, [intl, inviteCode, inviteUrl, inviteeRate]);

  return (
    // Mirrors the earnings card beside it: a title that opens its page, the
    // main block, then a hairline and a label-over-value row at the bottom,
    // so both cards' hairlines and bottom rows line up.
    <YStack flex={1} gap="$4">
      <YStack gap="$1">
        {/* The title opens the referral list. On touch its press area grows
            upward into the card padding, clear of the rate line below. */}
        <CardTitleLink
          testID={ReferFriendsTestIDs.inviteYourReferred}
          label={intl.formatMessage({ id: ETranslations.referral_home__title })}
          hint={intl.formatMessage({
            id: ETranslations.referral_referral_list,
          })}
          size="$headingLg"
          touch="top"
          onPress={navigateToYourReferred}
        />
        <RateLineTrigger valueSummary={valueSummary} />
      </YStack>
      <InviteLinkActions
        inviteUrl={inviteUrl}
        displayUrl={inviteCodeUrl}
        inviteCode={inviteCode}
        copyLabel={intl.formatMessage({
          id: ETranslations.referral_copy_link__action,
        })}
        copyLink={copyLink}
        shareButton={
          <IconButton
            testID={ReferFriendsTestIDs.inviteShareBtn}
            variant="secondary"
            icon="ShareOutline"
            title={intl.formatMessage({ id: ETranslations.explore_share })}
            onPress={handleShare}
          />
        }
        shareLabel={intl.formatMessage({ id: ETranslations.explore_share })}
        onShareCard={openShareCard}
      />
      <Divider mt="auto" borderColor={INVITE_CARD_BORDER_COLOR} />
      {/* Built like the earnings card's bottom cells (4px padding, label
          over value), so the two rows line up. The label opens the invite
          codes; the code with its copy cue copies it. */}
      <YStack ai="flex-start" gap="$1" py="$1" minWidth={0}>
        <CardTitleLink
          testID={ReferFriendsTestIDs.inviteManageCodes}
          label={intl.formatMessage({ id: ETranslations.referral_your_code })}
          hint={intl.formatMessage({
            id: ETranslations.referral_manage_codes__action,
          })}
          size="$bodyMd"
          color="$textSubdued"
          touch="top"
          onPress={onManageCodes}
          {...CODE_LABEL_POINTER_PROPS}
        />
        <XStack
          testID={ReferFriendsTestIDs.inviteCodeLine}
          maxWidth="100%"
          ai="center"
          gap="$2"
          borderRadius="$2"
          {...PRESSABLE_SURFACE_PROPS}
          {...POINTER_ROW_BLEED_PROPS}
          // Touch (tablets) grows it to 44pt down into the card padding,
          // away from the label's press area above.
          {...CODE_LINE_TOUCH_PROPS}
          onPress={handleCopy}
        >
          {/* Wraps rather than truncates: the code must read whole. */}
          <SizableText
            size="$bodyLgMedium"
            flexShrink={1}
            minWidth={0}
            style={CODE_WRAP_STYLE}
          >
            {inviteCode}
          </SizableText>
          <Icon
            name="Copy3Outline"
            size="$5"
            color="$iconSubdued"
            flexShrink={0}
          />
        </XStack>
      </YStack>
    </YStack>
  );
}

// Compact layouts keep this card to sharing: the code leads, then the link
// with its more-links menu. Sharing itself is the page's main action, pinned
// to the footer. As before the redesign, a tap anywhere on the code or link
// row copies it; the copy icons are only the cue, so the more-links menu is
// the one separate target and keeps its press off the row.
export function InviteCompactCard({
  inviteUrl,
  inviteCode,
  cardStyle,
  onManageCodes,
}: {
  inviteUrl: string;
  inviteCode: string;
  cardStyle: IInviteCardStyle;
  onManageCodes: () => void;
}) {
  const intl = useIntl();
  const { handleCopy, copyLink, inviteCodeUrl } = useReferralCodeCard({
    inviteUrl,
    inviteCode,
  });
  return (
    // Like the other cards: rows sit 4px inside the card on every side, so
    // a pressed row's surface keeps an even 4px gap, and the rows' own
    // padding puts the text 16px from the card edge.
    <YStack px="$4" py="$1" {...cardStyle}>
      {/* The code leads the card under its label, which opens the invite
          codes. A tap anywhere on the 44pt code row copies the code; the
          Copy button names that action, a step below the footer's. The
          label's 44pt press area takes 16pt above its text (the room to the
          card edge) and 8pt below, the gap to the code row, so the two
          never overlap. */}
      <YStack pt="$3" pb="$1.5" gap="$2">
        <CardTitleLink
          testID={ReferFriendsTestIDs.inviteManageCodes}
          label={intl.formatMessage({ id: ETranslations.referral_your_code })}
          hint={intl.formatMessage({
            id: ETranslations.referral_manage_codes__action,
          })}
          size="$bodyMd"
          color="$textSubdued"
          touch={16}
          {...COMPACT_ROW_BLEED_PROPS}
          onPress={onManageCodes}
        />
        <XStack
          testID={ReferFriendsTestIDs.inviteCodeRow}
          minHeight={44}
          ai="center"
          gap="$3"
          {...COMPACT_ROW_BLEED_PROPS}
          {...PRESSABLE_SURFACE_PROPS}
          onPress={handleCopy}
        >
          {/* Wraps rather than truncates: the code must read whole. */}
          <SizableText
            flex={1}
            minWidth={0}
            size="$headingXl"
            style={CODE_WRAP_STYLE}
          >
            {inviteCode}
          </SizableText>
          <Button
            testID={ReferFriendsTestIDs.inviteCodeCopyBtn}
            variant="secondary"
            size="small"
            icon="Copy3Outline"
            hitSlop={NATIVE_HIT_SLOP}
            onPress={handleCopy}
          >
            {intl.formatMessage({ id: ETranslations.global_copy })}
          </Button>
        </XStack>
      </YStack>
      <Divider my="$1" borderColor={INVITE_CARD_BORDER_COLOR} />
      <YStack
        testID={ReferFriendsTestIDs.inviteLinkRow}
        {...COMPACT_ROW_BLEED_PROPS}
        {...PRESSABLE_SURFACE_PROPS}
        onPress={copyLink}
      >
        <CompactFieldRow
          label={intl.formatMessage({
            id: ETranslations.referral_referral_link,
          })}
        >
          <InviteUrlText
            displayUrl={inviteCodeUrl}
            inviteCode={inviteCode}
            size="$bodyMdMedium"
          />
          <Icon name="Copy3Outline" size="$5" color="$iconSubdued" />
          {/* Last, at the row's edge, so its touch area does not cover the
              copy cue. */}
          <Stack pl="$1">
            <ReferralLinkDropdown inviteUrl={inviteUrl} />
          </Stack>
        </CompactFieldRow>
      </YStack>
    </YStack>
  );
}
