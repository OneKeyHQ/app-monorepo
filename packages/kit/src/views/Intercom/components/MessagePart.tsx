import { useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  Image,
  Input,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ColorTokens, IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IIntercomPart } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { parseSupportContextPart } from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import dateUtils from '@onekeyhq/shared/src/utils/dateUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { SupportAvatar } from './SupportAvatar';
import { SupportContextMessage } from './SupportContextCard';

// A softer corner where a bubble meets the next one of its group.
const BUBBLE_RADIUS = 18;
const GROUPED_RADIUS = 6;

// A one-line bubble on the side its author would take once loaded.
export function MessagePartSkeleton({
  isAdmin,
  width,
}: {
  isAdmin: boolean;
  width: number;
}) {
  return (
    <XStack
      alignSelf={isAdmin ? 'flex-start' : 'flex-end'}
      maxWidth={isAdmin ? '96%' : '85%'}
      alignItems="flex-end"
      gap="$2"
      mb="$4"
    >
      {isAdmin ? (
        <Skeleton w={28} h={28} radius="round" flexShrink={0} />
      ) : null}
      <Skeleton w={width} h={44} radius={BUBBLE_RADIUS} flexShrink={1} />
    </XStack>
  );
}

// A link or attachment in a bubble, drawn as a tappable gray area. Labels are
// often bare URLs or file names with nowhere to wrap, so they truncate to one
// line. The label shrinks instead of taking `flex={1}`: on native a growing
// label would stretch every bubble that holds a link to its maximum width.
function MessageLink({
  testID,
  icon,
  label,
  url,
  inverse,
  subdued = false,
}: {
  testID: string;
  icon: IKeyOfIcons;
  label: string;
  url: string;
  // The user's own bubble is drawn in the inverse colors.
  inverse: boolean;
  // Inline link text is usually the URL the message already shows, so it is
  // quieter than a file name or link title.
  subdued?: boolean;
}) {
  let labelColor: ColorTokens = '$text';
  if (inverse) {
    // Even when subdued: `$textInverseSubdued` is below 4.5:1 contrast on the
    // hover and press fill, so only the weight is quieter here.
    labelColor = '$textInverse';
  } else if (subdued) {
    labelColor = '$textSubdued';
  }
  // Native cuts a one-line text at its first line break, even when the rest
  // would fit.
  const oneLineLabel = label.replace(/\s+/g, ' ').trim();
  return (
    <Button
      testID={testID}
      variant="secondary"
      childrenAsText={false}
      justifyContent="flex-start"
      gap="$2"
      px="$3"
      py="$2.5"
      borderRadius="$3"
      {...(inverse && {
        bg: '$bgInverseHover',
        hoverStyle: { bg: '$bgInverseActive' },
        pressStyle: { bg: '$bgInverseActive' },
      })}
      onPress={() => openUrlExternal(url)}
    >
      <Icon
        name={icon}
        size="$5"
        color={inverse ? '$textInverseSubdued' : '$iconSubdued'}
        flexShrink={0}
      />
      <SizableText
        size={subdued ? '$bodyLg' : '$bodyLgMedium'}
        color={labelColor}
        numberOfLines={1}
        flexShrink={1}
      >
        {oneLineLabel}
      </SizableText>
    </Button>
  );
}

export function MessagePart({
  part,
  onQuickReply,
  onFormSubmit,
  onExpand,
  disabled,
  firstInGroup = true,
  lastInGroup = true,
}: {
  part: IIntercomPart;
  onQuickReply?: (partId: string, replyId: string, text: string) => void;
  // True requires a successful conversation read started after the form write.
  onFormSubmit?: (
    partId: string,
    identifier: string,
    value: string,
  ) => Promise<boolean>;
  // The message is about to grow in place.
  onExpand?: () => void;
  disabled?: boolean;
  firstInGroup?: boolean;
  lastInGroup?: boolean;
}) {
  const intl = useIntl();
  // Page information the user sent. It brings its own bubble, and any images
  // of the message follow under it.
  const context = useMemo(() => parseSupportContextPart(part), [part]);
  const blocks = context ? part.blocks.slice(1) : part.blocks;
  let bubbleColor = context ? undefined : '$bgInverse';
  if (part.isAdmin) bubbleColor = '$bgStrong';
  return (
    <XStack
      alignSelf={part.isAdmin ? 'flex-start' : 'flex-end'}
      maxWidth={part.isAdmin || context ? '96%' : '85%'}
      // A bubble sizes to its text, and a form field has none: it would
      // collapse to the width of its label.
      width={part.form ? '96%' : undefined}
      alignItems="flex-end"
      gap="$2"
      mb={lastInGroup ? '$4' : '$1'}
      testID={`support-message-${part.id}`}
    >
      {part.isAdmin ? (
        <YStack
          width={28}
          mb={lastInGroup ? '$6' : 0}
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          opacity={lastInGroup ? 1 : 0}
        >
          <SupportAvatar avatar={part.avatar} size={28} />
        </YStack>
      ) : null}
      <YStack
        flexShrink={1}
        flexGrow={part.form ? 1 : 0}
        minWidth={0}
        gap="$1.5"
      >
        <YStack
          borderRadius={BUBBLE_RADIUS}
          borderCurve="continuous"
          borderTopLeftRadius={
            part.isAdmin && !firstInGroup ? GROUPED_RADIUS : BUBBLE_RADIUS
          }
          borderTopRightRadius={
            !part.isAdmin && !firstInGroup ? GROUPED_RADIUS : BUBBLE_RADIUS
          }
          borderBottomLeftRadius={
            part.isAdmin && !lastInGroup ? GROUPED_RADIUS : BUBBLE_RADIUS
          }
          borderBottomRightRadius={
            !part.isAdmin && !lastInGroup ? GROUPED_RADIUS : BUBBLE_RADIUS
          }
          // A quiet fill instead of an outline: replies read as one surface,
          // and the translucent token stays visible in dark mode.
          bg={bubbleColor}
          px={context ? 0 : '$3.5'}
          py={context ? 0 : '$2.5'}
          gap="$2"
          alignItems={context ? 'flex-end' : undefined}
        >
          {context ? (
            <SupportContextMessage context={context} onExpand={onExpand} />
          ) : null}
          {blocks.map((block, index) => (
            <YStack key={`${part.id}-${index}`} gap="$2">
              {block.text ? (
                <SizableText
                  selectable
                  size={block.type === 'heading' ? '$headingMd' : '$bodyLg'}
                  color={part.isAdmin ? '$text' : '$textInverse'}
                >
                  {block.text}
                </SizableText>
              ) : null}
              {block.type === 'image' && block.url ? (
                <Image
                  source={{ uri: block.url }}
                  cachePolicy="none"
                  width={220}
                  maxWidth="100%"
                  height={Math.min(
                    280,
                    220 * ((block.height || 1) / (block.width || 1)),
                  )}
                  resizeMode="contain"
                />
              ) : null}
              {block.items?.map((item, itemIndex) => (
                <SizableText
                  key={`${itemIndex}-${item}`}
                  size="$bodyLg"
                  color={part.isAdmin ? '$text' : '$textInverse'}
                >{`${block.type === 'orderedList' ? `${itemIndex + 1}.` : '•'} ${item}`}</SizableText>
              ))}
              {block.url && block.type !== 'image' ? (
                <MessageLink
                  testID={`support-link-${part.id}-${index}`}
                  icon="LinkOutline"
                  label={
                    block.title ||
                    intl.formatMessage({ id: ETranslations.global_view })
                  }
                  url={block.url}
                  inverse={!part.isAdmin}
                />
              ) : null}
              {block.attachments?.map((attachment) => (
                <MessageLink
                  key={attachment.url}
                  testID={`support-attachment-${part.id}`}
                  icon="AttachmentOutline"
                  label={
                    attachment.name ||
                    intl.formatMessage({ id: ETranslations.global_view })
                  }
                  url={attachment.url}
                  inverse={!part.isAdmin}
                />
              ))}
              {block.links?.map((link) => (
                <MessageLink
                  key={link.url}
                  testID={`support-inline-link-${part.id}`}
                  icon="LinkOutline"
                  label={
                    link.text ||
                    intl.formatMessage({ id: ETranslations.global_view })
                  }
                  url={link.url}
                  inverse={!part.isAdmin}
                  subdued
                />
              ))}
            </YStack>
          ))}
          {part.form?.fields.map((field) => (
            <SupportFormField
              key={field.identifier}
              field={field}
              disabled={disabled}
              submit={async (value) => {
                return (
                  (await onFormSubmit?.(part.id, field.identifier, value)) ??
                  false
                );
              }}
            />
          ))}
          {part.hasUnsupportedContent && !part.form ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_not_available })}
            </SizableText>
          ) : null}
        </YStack>
        {lastInGroup && part.createdAt ? (
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            px="$1"
            textAlign={part.isAdmin ? 'left' : 'right'}
          >
            {part.isAdmin && part.author ? `${part.author} · ` : ''}
            {dateUtils.formatTime(new Date(part.createdAt * 1000), {
              hideSeconds: true,
            })}
          </SizableText>
        ) : null}
        {onQuickReply && part.replies.length ? (
          <XStack gap="$2" flexWrap="wrap">
            {part.replies.map((reply) => (
              <Button
                key={reply.id}
                testID={`support-quick-reply-${reply.id}`}
                disabled={disabled}
                borderRadius={18}
                variant="secondary"
                onPress={() => onQuickReply(part.id, reply.id, reply.text)}
              >
                {reply.text}
              </Button>
            ))}
          </XStack>
        ) : null}
      </YStack>
    </XStack>
  );
}

function SupportFormField({
  field,
  disabled,
  submit,
}: {
  field: NonNullable<IIntercomPart['form']>['fields'][number];
  disabled?: boolean;
  submit: (value: string) => Promise<boolean>;
}) {
  const intl = useIntl();
  const latestField = useRef(field);
  latestField.current = field;
  const [draft, setDraft] = useState<{
    value: string;
    awaitingSnapshot?: typeof field;
  }>();
  // Failed reads retain the field object; a new object is a server snapshot.
  const value =
    draft && (!draft.awaitingSnapshot || draft.awaitingSnapshot === field)
      ? draft.value
      : field.value;
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <YStack gap="$2">
      <SizableText size="$bodyMd">{field.label}</SizableText>
      <Input
        testID={`support-form-${field.identifier}`}
        value={value}
        onChangeText={(text) =>
          setDraft(text === field.value ? undefined : { value: text })
        }
        editable={!disabled && !field.disabled && !pending}
        keyboardType={field.type === 'email' ? 'email-address' : 'default'}
      />
      <Button
        testID={`support-form-submit-${field.identifier}`}
        loading={pending}
        disabled={disabled || field.disabled || !value.trim()}
        onPress={async () => {
          if (pending) return;
          setPending(true);
          setFailed(false);
          try {
            const refreshed = await submit(value);
            const snapshot = latestField.current;
            setDraft((current) => {
              if (current?.value !== value) return current;
              return refreshed
                ? undefined
                : { value, awaitingSnapshot: snapshot };
            });
          } catch {
            setFailed(true);
          } finally {
            setPending(false);
          }
        }}
      >
        {intl.formatMessage({
          id: failed
            ? ETranslations.global_retry
            : ETranslations.global_confirm,
        })}
      </Button>
    </YStack>
  );
}
