import { isIconName } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';
import type { INotificationBadgeIconDiagnostics } from '@onekeyhq/shared/types/notification';

const NOTIFICATION_TOPIC_ICONS = new Map<string, IKeyOfIcons>([
  [ENotificationPushTopicTypes.accountActivity, 'SwitchHorOutline'],
  [ENotificationPushTopicTypes.coinPriceAlert, 'ChartTrendingUpOutline'],
  [ENotificationPushTopicTypes.system, 'SpeakerPromoteOutline'],
]);

export function getNotificationBadgeIcon(
  extras: { icon?: unknown; topic?: unknown } | undefined,
): INotificationBadgeIconDiagnostics & { icon: IKeyOfIcons | undefined } {
  const serverIcon = extras?.icon;
  if (isIconName(serverIcon)) {
    return { icon: serverIcon, source: 'server', fallbackReason: 'none' };
  }

  let fallbackReason: INotificationBadgeIconDiagnostics['fallbackReason'] =
    'unknownIcon';
  if (serverIcon === undefined) {
    fallbackReason = 'missing';
  } else if (
    typeof serverIcon !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9]*$/.test(serverIcon)
  ) {
    fallbackReason = 'invalidFormat';
  }

  const topic = extras?.topic;
  const topicIcon =
    typeof topic === 'string' ? NOTIFICATION_TOPIC_ICONS.get(topic) : undefined;
  return {
    icon: topicIcon,
    source: topicIcon ? 'topic' : 'default',
    fallbackReason,
  };
}
