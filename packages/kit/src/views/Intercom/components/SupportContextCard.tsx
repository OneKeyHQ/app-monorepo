import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  SUPPORT_FIELDS,
  SUPPORT_TITLES,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';
import type { ISupportContext } from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';

import { useSupportLogText } from './supportLogText';

import type { IntlShape } from 'react-intl';

// This much shows at once; more waits behind one line that says how many.
const MAX_OPEN_FIELDS = 5;
const MAX_OPEN_LENGTH = 300;
// A status in a few words. A longer one is an error text.
const MAX_SUMMARY_STATUS = 60;

// The same from the first byte to "Sent": nothing moves while it uploads.
export const LOGS_BUBBLE_WIDTH = 256;

// Which one it is and how it stands. The status is read here and not repeated
// in the list below, unless it is too long: then this is only how it begins.
function getSummary(context: ISupportContext, intl: IntlShape) {
  const title = intl.formatMessage({ id: SUPPORT_TITLES[context.title].label });
  const status = context.fields.find((field) => field.name === 'status');
  const isDetailCut = (status?.value.length ?? 0) > MAX_SUMMARY_STATUS;
  return {
    title: context.description ?? title,
    detail: [context.description && title, status?.value]
      .filter(Boolean)
      .join(' · '),
    isDetailCut,
    rows: context.fields.filter((field) => isDetailCut || field !== status),
  };
}

export function SupportTile({
  icon,
  inverse,
  children,
  ...props
}: ComponentProps<typeof YStack> & {
  icon: (typeof SUPPORT_TITLES)[ISupportContext['title']]['icon'];
  inverse?: boolean;
}) {
  return (
    <YStack
      width={40}
      height={40}
      flexShrink={0}
      borderRadius="$2.5"
      borderCurve="continuous"
      alignItems="center"
      justifyContent="center"
      bg={inverse ? '$bgInverseHover' : '$bgStrong'}
      {...props}
    >
      {children ?? (
        <Icon
          name={icon}
          size="$5"
          color={inverse ? '$iconInverse' : '$icon'}
        />
      )}
    </YStack>
  );
}

function ContextSummary({
  context,
  status,
  numberOfLines,
  inverse = false,
  end,
}: {
  context: ISupportContext;
  // Instead of what the context says.
  status?: string;
  numberOfLines?: number;
  // In the user's own bubble.
  inverse?: boolean;
  end?: ReactNode;
}) {
  const { title, isDetailCut, ...summary } = getSummary(context, useIntl());
  const detail = status ?? summary.detail;
  return (
    <XStack gap="$3" alignItems="center">
      <SupportTile
        inverse={inverse}
        icon={SUPPORT_TITLES[context.title].icon}
      />
      <YStack flexShrink={1} flexGrow={end ? 0 : 1} minWidth={0}>
        <SizableText
          size="$bodyLgMedium"
          color={inverse ? '$textInverse' : '$text'}
          numberOfLines={numberOfLines}
          style={{ wordBreak: 'break-word' } as object}
        >
          {title}
        </SizableText>
        {detail ? (
          <SizableText
            size="$bodyMd"
            color={inverse ? '$textInverseSubdued' : '$textSubdued'}
            numberOfLines={isDetailCut ? 2 : numberOfLines}
            style={{ wordBreak: 'break-word' } as object}
          >
            {detail}
          </SizableText>
        ) : null}
      </YStack>
      {end}
    </XStack>
  );
}

// Every value in full: this is what the user agrees to send.
function ContextFields({
  fields,
  stacked,
}: {
  fields: ISupportContext['fields'];
  // The value under its name: an instance ID needs the whole line.
  stacked?: boolean;
}) {
  const intl = useIntl();
  const logText = useSupportLogText();
  const getLabel = (name: (typeof fields)[number]['name']) => {
    if (name === 'uploadedAt') return logText('support_log_uploaded_at__title');
    const { label, wire } = SUPPORT_FIELDS[name];
    return label ? intl.formatMessage({ id: label }) : wire;
  };
  return (
    <YStack gap="$2">
      {fields.map(({ name, value }, index) => (
        <XStack
          key={`${name}-${index}`}
          flexDirection={stacked ? 'column' : 'row'}
          gap={stacked ? 0 : '$3'}
          alignItems="flex-start"
        >
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            width={stacked ? undefined : 96}
            flexShrink={0}
          >
            {getLabel(name)}
          </SizableText>
          <SizableText
            selectable
            size="$bodyMd"
            flex={stacked ? undefined : 1}
            minWidth={0}
            // A hash has no place to wrap at on web.
            style={{ wordBreak: 'break-word' } as object}
          >
            {value}
          </SizableText>
        </XStack>
      ))}
    </YStack>
  );
}

const Chevron = ({
  expanded,
  inverse,
}: {
  expanded: boolean;
  inverse?: boolean;
}) => (
  <Icon
    name={expanded ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'}
    size="$5"
    flexShrink={0}
    // The arrow is 10 wide in a box of 20; its end stands on the edge.
    mr={-5}
    color={inverse ? '$textInverseSubdued' : '$iconSubdued'}
  />
);

// As high as the composer below (46) to the touch, the usual 38 beside a mouse.
// Little room at the sides, so that a long "Retry" stays on one line at 375.
const ACTION_STYLE = {
  px: '$1.5',
  py: '$2.5',
  $gtMd: { py: '$1.5' },
  // Where it still takes two lines.
  textAlign: 'center',
} as const;

export function SupportRequestCard({
  testID,
  children,
}: {
  testID: string;
  children: ReactNode;
}) {
  return (
    <YStack
      testID={testID}
      borderRadius={22}
      borderCurve="continuous"
      borderWidth={1}
      borderColor="$borderSubdued"
      bg="$bgApp"
      p="$4"
      gap="$4"
    >
      {children}
    </YStack>
  );
}

export function SupportRequestActions({
  testID,
  disabled,
  sending = false,
  failed = false,
  onAllow,
  onDecline,
}: {
  testID: string;
  disabled: boolean;
  sending?: boolean;
  failed?: boolean;
  onAllow: () => void;
  onDecline: () => void;
}) {
  const intl = useIntl();
  return (
    <XStack gap="$2.5">
      <Button
        testID={`${testID}-decline`}
        flex={1}
        flexBasis={0}
        {...ACTION_STYLE}
        disabled={sending}
        onPress={onDecline}
      >
        {intl.formatMessage({
          id: ETranslations.support_context_decline__action,
        })}
      </Button>
      <Button
        testID={`${testID}-allow`}
        flex={1}
        flexBasis={0}
        {...ACTION_STYLE}
        variant="primary"
        loading={sending}
        disabled={disabled || sending}
        onPress={onAllow}
      >
        {intl.formatMessage({
          id: failed ? ETranslations.global_retry : ETranslations.global_send,
        })}
      </Button>
    </XStack>
  );
}

// Asks before anything is sent. As wide as the composer, since it speaks for
// the app; what the user has sent stands on the right.
export function SupportContextRequest({
  context,
  status,
  disabled,
  logs,
  onExpand,
  onAllow,
  onDecline,
}: {
  context: ISupportContext;
  status: 'waiting' | 'sending' | 'failed';
  disabled: boolean;
  // What may go along (SupportLogsOption).
  logs?: ReactNode;
  onExpand: () => void;
  onAllow: () => void;
  onDecline: () => void;
}) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);
  const { rows } = getSummary(context, intl);
  const collapsible =
    rows.length > MAX_OPEN_FIELDS ||
    rows.reduce((sum, { value }) => sum + value.length, 0) > MAX_OPEN_LENGTH;
  const sending = status === 'sending';
  const failed = status === 'failed';
  return (
    <SupportRequestCard testID="support-context-request">
      <SizableText size="$headingMd">
        {intl.formatMessage({
          id: ETranslations.support_context_request__title,
        })}
      </SizableText>
      <YStack gap="$2">
        <YStack
          borderRadius="$3"
          borderCurve="continuous"
          bg="$bgSubdued"
          p="$3"
          gap="$3"
        >
          <ContextSummary context={context} />
          <Divider borderColor="$borderSubdued" />
          {collapsible ? (
            <XStack
              testID="support-context-toggle"
              role="button"
              justifyContent="space-between"
              alignItems="center"
              // 44 high to the touch, without taking more room.
              py="$3"
              my="$-3"
              hoverStyle={{ opacity: 0.7 }}
              pressStyle={{ opacity: 0.5 }}
              onPress={() => {
                if (!expanded) onExpand();
                setExpanded(!expanded);
              }}
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage(
                  { id: ETranslations.support_context_more__title },
                  { count: rows.length },
                )}
              </SizableText>
              <Chevron expanded={expanded} />
            </XStack>
          ) : null}
          {!collapsible || expanded ? <ContextFields fields={rows} /> : null}
        </YStack>
        {logs}
      </YStack>
      {failed ? (
        <SizableText size="$bodyMd" color="$textCritical">
          {intl.formatMessage({
            id: ETranslations.support_context_send_failed__msg,
          })}
        </SizableText>
      ) : null}
      <SupportRequestActions
        testID="support-context"
        disabled={disabled}
        sending={sending}
        failed={failed}
        onAllow={onAllow}
        onDecline={onDecline}
      />
    </SupportRequestCard>
  );
}

// The same information as a message: an attachment in the user's bubble.
export function SupportContextMessage({
  context,
  onExpand,
}: {
  context: ISupportContext;
  onExpand?: () => void;
}) {
  const intl = useIntl();
  const [expanded, setExpanded] = useState(false);
  const { rows } = getSummary(context, intl);
  const logText = useSupportLogText();
  const isLogs = context.title === 'logs';
  let width = isLogs ? LOGS_BUBBLE_WIDTH : undefined;
  if (expanded) width = 320;
  return (
    // Opened, the details follow as a quiet block of their own. In the bubble
    // they would be a large black area, or a white one in dark mode.
    <YStack
      testID="support-context-message"
      width={width}
      maxWidth="100%"
      gap="$1"
    >
      <YStack
        testID="support-context-toggle"
        role="button"
        borderRadius={18}
        borderCurve="continuous"
        borderBottomRightRadius={expanded ? 6 : 18}
        bg="$bgInverse"
        p="$3"
        hoverStyle={{ opacity: 0.9 }}
        pressStyle={{ opacity: 0.8 }}
        onPress={() => {
          if (!expanded) onExpand?.();
          setExpanded(!expanded);
        }}
      >
        <ContextSummary
          inverse
          context={context}
          status={isLogs ? logText('support_log_sent__status') : undefined}
          numberOfLines={expanded ? undefined : 2}
          end={
            <XStack ml="auto">
              <Chevron inverse expanded={expanded} />
            </XStack>
          }
        />
      </YStack>
      {expanded ? (
        <YStack
          borderRadius={18}
          borderCurve="continuous"
          borderTopRightRadius={6}
          bg="$bgSubdued"
          p="$3"
        >
          <ContextFields fields={rows} stacked={isLogs} />
        </YStack>
      ) : null}
    </YStack>
  );
}
