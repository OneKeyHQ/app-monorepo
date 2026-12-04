import { isIconName } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';
import type { INotificationPushMessageExtras } from '@onekeyhq/shared/types/notification';

const NOTIFICATION_TOPIC_ICONS: Partial<
  Record<ENotificationPushTopicTypes, IKeyOfIcons>
> = {
  [ENotificationPushTopicTypes.accountActivity]: 'SwitchHorOutline',
  [ENotificationPushTopicTypes.coinPriceAlert]: 'ChartTrendingUpOutline',
  [ENotificationPushTopicTypes.system]: 'SpeakerPromoteOutline',
};

/**
 * The badge icon of an in-app push notification: the icon the server sent,
 * then the topic icon. A server icon this build does not have falls back, so
 * a newer server never leaves the badge empty.
 */
export function getNotificationBadgeIcon(
  extras: Pick<INotificationPushMessageExtras, 'icon' | 'topic'> | undefined,
): IKeyOfIcons | undefined {
  const serverIcon = extras?.icon;
  if (isIconName(serverIcon)) {
    return serverIcon;
  }
  // `topic` is typed as account activity but carries any topic.
  const topic = extras?.topic as ENotificationPushTopicTypes | undefined;
  return topic ? NOTIFICATION_TOPIC_ICONS[topic] : undefined;
}
