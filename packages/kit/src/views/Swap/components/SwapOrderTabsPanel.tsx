import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { ButtonFrame, SizableText, XStack, YStack } from '@onekeyhq/components';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../utils/swapDesktopCardShadow';

type ISwapOrderPanelTab = 'open' | 'history';
export type ISwapRatePanelTab = 'rate' | ISwapOrderPanelTab;
export type ISwapRateTab = {
  activeTab: ISwapRatePanelTab;
  onChange: (tab: ISwapRatePanelTab) => void;
  onTabPress?: (tab: ISwapRatePanelTab) => void;
  chart: ReactNode;
};

function TabPill({
  testID,
  label,
  textSize,
  selected,
  onPress,
}: {
  testID: string;
  label: string;
  textSize: '$bodyLgMedium' | '$headingMd';
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <ButtonFrame
      testID={testID}
      aria-pressed={selected}
      accessibilityState={{ selected }}
      focusable
      borderWidth={0}
      focusVisibleStyle={{
        outlineColor: '$focusRing',
        outlineWidth: 2,
        outlineStyle: 'solid',
      }}
      px="$2.5"
      py="$1"
      borderRadius="$3"
      bg={selected ? '$bgStrong' : '$transparent'}
      cursor="pointer"
      userSelect="none"
      hoverStyle={selected ? undefined : { bg: '$bgHover' }}
      pressStyle={selected ? undefined : { bg: '$bgActive' }}
      onPress={onPress}
    >
      <SizableText size={textSize} color={selected ? '$text' : '$textSubdued'}>
        {label}
      </SizableText>
    </ButtonFrame>
  );
}

export function SwapOrderTabsPanel({
  borderless,
  rateTab,
  children,
}: {
  // Beside the form on a landscape tablet. No border or padding: the tabs and
  // orders line up with the page's columns and the tabs sit level with the
  // page's own. It takes the height of its slot instead of its own bounds.
  borderless?: boolean;
  rateTab?: ISwapRateTab;
  children: (activeTab: ISwapOrderPanelTab) => ReactNode;
}) {
  const intl = useIntl();
  const [orderTab, setOrderTab] = useState<ISwapOrderPanelTab>('open');
  const tabTextSize = rateTab ? '$bodyLgMedium' : '$headingMd';
  const activeTab = rateTab?.activeTab ?? orderTab;
  const setActiveTab = rateTab?.onChange ?? setOrderTab;

  const selectTab = (tab: ISwapRatePanelTab) => {
    if (tab === activeTab) return;
    if (rateTab) {
      rateTab.onTabPress?.(tab);
      rateTab.onChange(tab);
    } else if (tab !== 'rate') {
      setOrderTab(tab);
    }
  };

  const switchToOpenTab = useCallback(() => {
    setActiveTab('open');
  }, [setActiveTab]);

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
      <XStack
        gap="$1"
        alignItems="center"
        flexWrap={rateTab ? 'wrap' : undefined}
      >
        {rateTab ? (
          <TabPill
            testID="swap-order-tab-rate"
            textSize={tabTextSize}
            label={intl.formatMessage({
              id: ETranslations.swap_twap_price_protection__title,
            })}
            selected={activeTab === 'rate'}
            onPress={() => selectTab('rate')}
          />
        ) : null}
        <TabPill
          testID="swap-order-tab-open"
          textSize={tabTextSize}
          label={intl.formatMessage({ id: ETranslations.Limit_open_order })}
          selected={activeTab === 'open'}
          onPress={() => selectTab('open')}
        />
        <TabPill
          testID="swap-order-tab-history"
          textSize={tabTextSize}
          label={intl.formatMessage({ id: ETranslations.Limit_order_history })}
          selected={activeTab === 'history'}
          onPress={() => selectTab('history')}
        />
      </XStack>
      {activeTab === 'rate' ? rateTab?.chart : children(activeTab)}
    </YStack>
  );
}
