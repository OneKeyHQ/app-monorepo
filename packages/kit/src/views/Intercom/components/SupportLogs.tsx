import { useContext } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Icon,
  IconButton,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { showDiagnosticLogsContentsDialog } from '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/showDiagnosticLogsContentsDialog';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { SUPPORT_TITLES } from '@onekeyhq/shared/src/modules3rdParty/intercom/supportContext';

import {
  type ISupportLogJob,
  removeSupportLogJob,
} from '../client/supportLogStore';
import {
  isSupportLogFailed,
  retrySupportLog,
} from '../client/supportLogUpload';
import { SupportPanelContext } from '../hooks/useSupportNavigation';

import {
  LOGS_BUBBLE_WIDTH,
  SupportRequestActions,
  SupportRequestCard,
  SupportTile,
} from './SupportContextCard';
import { useSupportLogText } from './supportLogText';

const LOGS = SUPPORT_TITLES.logs;

// The icon alone, where it stands.
const PLAIN_ICON = { variant: 'tertiary', size: 'small', m: 0, p: 0 } as const;

// A title with the way to what the logs hold, and what they are for.
function LogsHeading({
  title,
  size,
}: {
  title: string;
  size: '$bodyLgMedium' | '$headingMd';
}) {
  const intl = useIntl();
  const text = useSupportLogText();
  // Above the panel, which stands over ordinary dialogs.
  const overlayLevel = useContext(SupportPanelContext) ? 'secure' : undefined;
  const label = intl.formatMessage({
    id: ETranslations.settings_diagnostic_logs_contents__title,
  });
  return (
    <YStack flex={1} minWidth={0}>
      <XStack alignItems="center" gap="$1.5">
        <SizableText size={size} flexShrink={1}>
          {title}
        </SizableText>
        <IconButton
          testID="support-logs-contents"
          {...PLAIN_ICON}
          icon="InfoCircleOutline"
          iconSize="$4.5"
          iconProps={{ color: '$iconSubdued' }}
          accessibilityLabel={label}
          aria-label={label}
          // A full-width question mark ends in half its width of nothing.
          ml={title.endsWith('？') ? -7 : 0}
          // 44 square to the touch. Not a press of the row around it.
          hitSlop={13}
          onPress={() =>
            void showDiagnosticLogsContentsDialog({ intl, overlayLevel })
          }
        />
      </XStack>
      <SizableText size="$bodyMd" color="$textSubdued">
        {text('support_log_purpose__desc')}
      </SizableText>
    </YStack>
  );
}

// On the card of a page: whether the logs go along.
export function SupportLogsOption({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const label = useIntl().formatMessage({ id: LOGS.label });
  return (
    <XStack
      testID="support-logs-option"
      borderRadius="$3"
      borderCurve="continuous"
      bg="$bgSubdued"
      p="$3"
      gap="$3"
      alignItems="center"
      userSelect="none"
      {...(!disabled && {
        hoverStyle: { opacity: 0.8 },
        pressStyle: { opacity: 0.6 },
        onPress: () => onChange(!checked),
      })}
    >
      <SupportTile icon={LOGS.icon} />
      <LogsHeading size="$bodyLgMedium" title={label} />
      <Checkbox
        testID="support-logs-checkbox"
        value={checked}
        disabled={disabled}
        accessibilityLabel={label}
        shouldStopPropagation
        onChange={(value) => onChange(!!value)}
        containerProps={{ py: 0, flexShrink: 0 }}
      />
    </XStack>
  );
}

// The same question on its own, asked for in the conversation.
export function SupportLogsRequest({
  disabled,
  onAllow,
  onDecline,
}: {
  disabled: boolean;
  onAllow: () => void;
  onDecline: () => void;
}) {
  const intl = useIntl();
  return (
    <SupportRequestCard testID="support-logs-request">
      <LogsHeading
        size="$headingMd"
        title={intl.formatMessage({
          id: ETranslations.support_log_consent_send__title,
        })}
      />
      <SupportRequestActions
        testID="support-logs"
        disabled={disabled}
        onAllow={onAllow}
        onDecline={onDecline}
      />
    </SupportRequestCard>
  );
}

function useStatus({ stage, percent }: ISupportLogJob) {
  const intl = useIntl();
  const text = useSupportLogText();
  switch (stage) {
    case 'preparing':
      return text('support_log_preparing__status');
    case 'uploading':
      return percent === undefined
        ? text('support_log_uploading__status')
        : text('support_log_uploading_percent__status', percent);
    case 'uploadFailed':
      return text('support_log_upload_failed__status');
    case 'rateLimited':
      return intl.formatMessage({
        id: ETranslations.support_log_rate_limited__title,
      });
    case 'sendFailed':
      return text('support_log_send_failed__status');
    default:
      return text('support_log_confirming__status');
  }
}

// Logs that are not sent yet. As large as the message that takes its place.
export function SupportLogsBubble({ job }: { job: ISupportLogJob }) {
  const intl = useIntl();
  const failed = isSupportLogFailed(job);
  const status = useStatus(job);
  const cancelLabel = intl.formatMessage({
    id: failed ? ETranslations.global_remove : ETranslations.global_cancel,
  });
  return (
    <YStack
      testID="support-logs-pending"
      alignSelf="flex-end"
      alignItems="flex-end"
      maxWidth="96%"
      gap="$2"
    >
      <XStack
        width={LOGS_BUBBLE_WIDTH}
        maxWidth="100%"
        borderRadius={18}
        borderCurve="continuous"
        bg="$bgInverse"
        p="$3"
        gap="$3"
        alignItems="center"
      >
        <SupportTile
          inverse
          icon={LOGS.icon}
          {...(failed
            ? {
                bg: '$bgCriticalEmphasis',
                children: (
                  <Icon name="ErrorSolid" size="$5" color="$iconOnColor" />
                ),
              }
            : { children: <Spinner size="small" color="$iconInverse" /> })}
        />
        <YStack flex={1} minWidth={0}>
          <SizableText size="$bodyLgMedium" color="$textInverse">
            {intl.formatMessage({ id: LOGS.label })}
          </SizableText>
          <SizableText
            testID="support-logs-status"
            size="$bodyMd"
            color={failed ? '$textInverse' : '$textInverseSubdued'}
            fontVariant={['tabular-nums']}
          >
            {status}
          </SizableText>
        </YStack>
        <IconButton
          testID="support-logs-cancel"
          {...PLAIN_ICON}
          icon="CrossedSmallOutline"
          iconProps={{ color: '$textInverseSubdued' }}
          accessibilityLabel={cancelLabel}
          aria-label={cancelLabel}
          // The cross is 10 wide in a box of 20, like the arrow of a message.
          mr={-5}
          hitSlop={12}
          // The message is on its way: too late to keep it back.
          disabled={job.stage === 'sending'}
          opacity={job.stage === 'sending' ? 0 : 1}
          onPress={() => removeSupportLogJob(job.id)}
        />
      </XStack>
      {failed ? (
        <XStack gap="$2.5" alignItems="center" justifyContent="flex-end">
          {job.stage === 'rateLimited' ? (
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              flexShrink={1}
              textAlign="right"
            >
              {intl.formatMessage({
                id: ETranslations.support_log_rate_limited__desc,
              })}
            </SizableText>
          ) : null}
          <Button
            testID="support-logs-retry"
            size="small"
            flexShrink={0}
            hitSlop={8}
            onPress={() => retrySupportLog(job.id)}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </XStack>
      ) : null}
    </YStack>
  );
}
