import { useIntl } from 'react-intl';

import { SizableText, Skeleton, XStack, YStack } from '@onekeyhq/components';
import { SupportUnreadDot } from '@onekeyhq/kit/src/components/SupportUnreadDot';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IIntercomConversation } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';
import { formatRelativeTimeAbbr } from '@onekeyhq/shared/src/utils/dateUtils';

import { SupportAvatar } from './SupportAvatar';

// Same box as a loaded row, so the list does not move when data arrives.
export function ConversationRowSkeleton() {
  return (
    <XStack mx="$2" px="$3" py="$3" gap="$3" alignItems="center">
      <Skeleton w={32} h={32} radius="round" flexShrink={0} />
      <YStack flex={1} minWidth={0} gap="$1">
        <Skeleton.BodyMd w={120} />
        <Skeleton.BodyMd w={200} maxWidth="100%" />
      </YStack>
    </XStack>
  );
}

export function ConversationRow({
  conversation,
  onPress,
}: {
  conversation: IIntercomConversation;
  onPress: () => void;
}) {
  const intl = useIntl();
  const last = conversation.parts.at(-1);
  const admin = conversation.parts.findLast((part) => part.isAdmin);
  const summary = last?.blocks
    .map((block) => block.text || block.title)
    .filter(Boolean)
    .join(' ');
  return (
    <XStack
      testID={`support-conversation-${conversation.id}`}
      role="button"
      onPress={onPress}
      // Inset rows with a rounded highlight, like the app's other lists; the
      // gap between rows replaces dividers.
      mx="$2"
      px="$3"
      py="$3"
      gap="$3"
      alignItems="center"
      borderRadius="$3"
      borderCurve="continuous"
      {...listItemPressStyle}
    >
      <SupportAvatar avatar={conversation.header.avatars[0] ?? admin?.avatar} />
      <YStack flex={1} minWidth={0} gap="$1">
        <XStack gap="$2" alignItems="center">
          <SizableText
            flex={1}
            size={conversation.read ? '$bodyMd' : '$bodyMdMedium'}
            numberOfLines={1}
          >
            {conversation.title ||
              intl.formatMessage({ id: ETranslations.global_support })}
          </SizableText>
          {conversation.updatedAt ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {formatRelativeTimeAbbr(conversation.updatedAt)}
            </SizableText>
          ) : null}
        </XStack>
        {admin?.author && admin.author !== conversation.title ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {admin.author}
          </SizableText>
        ) : null}
        <XStack alignItems="center" gap="$2">
          <SizableText
            flex={1}
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
          >
            {summary ||
              intl.formatMessage({ id: ETranslations.global_support })}
          </SizableText>
          {!conversation.read ? (
            // Sits in the row flow here instead of a corner. Fixed 8 dp: the
            // default size token shrinks on narrow Android screens.
            <SupportUnreadDot
              testID={`support-unread-${conversation.id}`}
              position="relative"
              width={8}
              height={8}
            />
          ) : null}
        </XStack>
      </YStack>
    </XStack>
  );
}
