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
      px="$5"
      pt="$5"
      pb="$5"
      gap="$3"
      borderRadius="$5"
      borderWidth={1}
      borderColor="$borderSubdued"
      minHeight={362}
      maxHeight={654}
      elevationAndroid="$1"
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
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
