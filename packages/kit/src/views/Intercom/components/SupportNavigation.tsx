import { useRef } from 'react';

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
import platformEnv from '@onekeyhq/shared/src/platformEnv';

type ITabKeyEvent = {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  preventDefault: () => void;
};

const FOCUS_VISIBLE_STYLE = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// On a wide web, desktop or extension screen support floats in a window with
// 24 px corners ($6, see createWebModalNavigator). The bar insets its tabs by
// 8 px ($2), so the tab corners beside the window's take 24 - 8 = 16 px ($4)
// and stay concentric with them. Elsewhere the window's bottom corners are
// square or the screen's own, and every tab corner keeps 8 px. Physical
// corners: Tamagui's web styles do not turn the Start and End corner props
// into CSS.
function windowCornerStyle(index: number, count: number) {
  if (platformEnv.isNative) return undefined;
  if (index === 0) return { borderBottomLeftRadius: '$4' } as const;
  if (index === count - 1) return { borderBottomRightRadius: '$4' } as const;
  return undefined;
}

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
  const tabs = useRef<({ focus?: () => void } | null)[]>([]);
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
      {items.map((item, index) => (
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
          $gtMd={windowCornerStyle(index, items.length)}
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          onPress={item.onPress}
          // Keyboard access is web-only, as a tab list: Tab reaches the
          // selected tab, the arrow keys move to and open the other one, and
          // Enter or Space opens the focused one.
          {...(!platformEnv.isNative && {
            ref: (element: { focus?: () => void } | null) => {
              tabs.current[index] = element;
            },
            tabIndex: item.selected ? 0 : -1,
            focusVisibleStyle: FOCUS_VISIBLE_STYLE,
            onKeyDown: (event: ITabKeyEvent) => {
              // Leave the browser's and system's own shortcuts alone.
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              const count = items.length;
              let next = -1;
              if (event.key === 'ArrowRight') next = (index + 1) % count;
              else if (event.key === 'ArrowLeft')
                next = (index - 1 + count) % count;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = count - 1;
              else if (event.key === 'Enter' || event.key === ' ') next = index;
              if (next < 0) return;
              event.preventDefault();
              items[next].onPress();
              tabs.current[next]?.focus?.();
            },
          })}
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
