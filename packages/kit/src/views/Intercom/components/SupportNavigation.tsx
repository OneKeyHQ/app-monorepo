import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps } from '@onekeyhq/components';
import { SupportUnreadDot } from '@onekeyhq/kit/src/components/SupportUnreadDot';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function SupportNavigation({
  home,
  unread,
  onHome,
  onMessages,
  homeLabel,
  messagesLabel,
  loading,
}: {
  home: boolean;
  unread: number;
  onHome: () => void;
  onMessages: () => void;
  homeLabel?: string;
  messagesLabel?: string;
  loading?: boolean;
}) {
  const intl = useIntl();
  const items: {
    id: string;
    label: string;
    icon: IIconProps['name'];
    selected: boolean;
    onPress: () => void;
    badge?: number;
  }[] = [
    {
      id: 'support-home',
      label: homeLabel || intl.formatMessage({ id: ETranslations.global_home }),
      icon: home ? 'HomeSimpleSolid' : 'HomeSimpleOutline',
      selected: home,
      onPress: onHome,
    },
    {
      id: 'support-message-history',
      label: messagesLabel || '',
      icon: home ? 'MessageTextOutline' : 'MessageTextSolid',
      selected: !home,
      onPress: onMessages,
      badge: unread,
    },
  ];
  return (
    <XStack
      testID="support-navigation"
      role="tablist"
      bg="$bgApp"
      borderTopWidth={StyleSheet.hairlineWidth}
      borderTopColor="$borderSubdued"
      px="$2"
      py="$2"
    >
      {items.map((item) => (
        <YStack
          key={item.id}
          testID={item.id}
          role="tab"
          aria-selected={item.selected}
          accessibilityState={{ selected: item.selected }}
          accessibilityLabel={`${item.label}${item.badge ? ` (${item.badge})` : ''}`}
          aria-label={`${item.label}${item.badge ? ` (${item.badge})` : ''}`}
          flex={1}
          // Web sizes a flex item from its content; equal tabs must not move
          // when a label loads or changes length.
          flexBasis={0}
          minHeight={52}
          alignItems="center"
          justifyContent="center"
          gap="$1"
          borderRadius="$2"
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          onPress={item.onPress}
        >
          <XStack>
            <Icon
              name={item.icon}
              size="$6"
              // Same colors as the app's own tab bar.
              color={item.selected ? '$iconActive' : '$iconSubdued'}
            />
            {item.badge ? (
              // Fixed 8 dp: the default size token shrinks on narrow Android
              // screens.
              <SupportUnreadDot
                testID={`${item.id}-unread-dot`}
                top={-2}
                right={-5}
                width={8}
                height={8}
              />
            ) : null}
          </XStack>
          {loading ? (
            <Skeleton.BodySm w={40} />
          ) : (
            // Only the color marks the selected tab: a weight change would
            // reflow the label by a pixel.
            <SizableText
              size="$bodySmMedium"
              color={item.selected ? '$text' : '$textSubdued'}
            >
              {item.label}
            </SizableText>
          )}
        </YStack>
      ))}
    </XStack>
  );
}
