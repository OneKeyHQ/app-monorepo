import { memo, useCallback, useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, Stack, XStack, YStack } from '@onekeyhq/components';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IFetchLimitOrderRes } from '@onekeyhq/shared/types/swap/types';

import LimitOrderList from '../pages/components/LimitOrderList';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../utils/swapDesktopCardShadow';

type ILimitPanelTab = 'open' | 'history';

interface ILimitDesktopOrderPanelProps {
  onOpenOrdersClick: (item: IFetchLimitOrderRes) => void;
  // Beside the form on a landscape tablet. No border or padding: the tabs and
  // orders line up with the page's columns and the tabs sit level with the
  // page's own. It takes the height of its slot instead of its own bounds.
  borderless?: boolean;
}

function TabPill({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Stack
      px="$2.5"
      py="$1"
      borderRadius="$3"
      bg={selected ? '$bgStrong' : undefined}
      cursor="pointer"
      userSelect="none"
      hoverStyle={selected ? undefined : { bg: '$bgHover' }}
      pressStyle={selected ? undefined : { bg: '$bgActive' }}
      onPress={onPress}
    >
      <SizableText
        size="$headingMd"
        color={selected ? '$text' : '$textSubdued'}
      >
        {label}
      </SizableText>
    </Stack>
  );
}

function LimitDesktopOrderPanel({
  onOpenOrdersClick,
  borderless,
}: ILimitDesktopOrderPanelProps) {
  const intl = useIntl();
  const [activeTab, setActiveTab] = useState<ILimitPanelTab>('open');

  const switchToOpenTab = useCallback(() => {
    setActiveTab('open');
  }, []);

  useEffect(() => {
    appEventBus.on(
      EAppEventBusNames.SwapLimitOrderBuildSuccess,
      switchToOpenTab,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapLimitOrderBuildSuccess,
        switchToOpenTab,
      );
    };
  }, [switchToOpenTab]);

  return (
    <YStack
      px={borderless ? '$0' : '$5'}
      pt={borderless ? '$0' : '$5'}
      pb="$5"
      gap="$3"
      borderRadius="$5"
      borderWidth={borderless ? 0 : 1}
      borderColor="$borderSubdued"
      flex={borderless ? 1 : undefined}
      minHeight={362}
      maxHeight={borderless ? undefined : 654}
      elevationAndroid={borderless ? undefined : '$1'}
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={borderless ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
    >
      <XStack gap="$1" alignItems="center">
        <TabPill
          label={intl.formatMessage({ id: ETranslations.Limit_open_order })}
          selected={activeTab === 'open'}
          onPress={() => setActiveTab('open')}
        />
        <TabPill
          label={intl.formatMessage({ id: ETranslations.Limit_order_history })}
          selected={activeTab === 'history'}
          onPress={() => setActiveTab('history')}
        />
      </XStack>
      <YStack flex={1} minHeight={300}>
        <LimitOrderList type={activeTab} onClickCell={onOpenOrdersClick} />
      </YStack>
    </YStack>
  );
}

export default memo(LimitDesktopOrderPanel);
