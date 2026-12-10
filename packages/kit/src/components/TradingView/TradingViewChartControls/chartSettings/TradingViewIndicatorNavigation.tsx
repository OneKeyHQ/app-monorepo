import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Icon,
  IconButton,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { TabBarItem } from '@onekeyhq/components/src/composite/TabBar';
import { DesktopTabItem } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopTabItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  canAddTradingViewIndicatorInstance,
  getTradingViewIndicatorInstanceLabel,
} from './TradingViewIndicatorInstances';

import type {
  ITradingViewSettingsMockIndicator,
  ITradingViewSettingsMockIndicatorScope,
} from './TradingViewSettingsMockState';

export function TradingViewIndicatorScopeTabs({
  value,
  indicators,
  maxActiveSubIndicatorCount,
  onChange,
}: {
  value: ITradingViewSettingsMockIndicatorScope;
  indicators: ITradingViewSettingsMockIndicator[];
  maxActiveSubIndicatorCount: number | null;
  onChange: (value: ITradingViewSettingsMockIndicatorScope) => void;
}) {
  const intl = useIntl();
  const activeSubIndicatorCount = indicators.filter(
    (indicator) => indicator.scope === 'sub' && indicator.active,
  ).length;
  const subIndicatorCountLabel =
    maxActiveSubIndicatorCount === null
      ? `${activeSubIndicatorCount}`
      : `${activeSubIndicatorCount}/${maxActiveSubIndicatorCount}`;
  const tabs = [
    {
      label: intl.formatMessage({
        id: ETranslations.market_main_chart_indicators,
      }),
      value: 'main' as const,
    },
    {
      label: `${intl.formatMessage({
        id: ETranslations.market_sub_chart_indicators,
      })} (${subIndicatorCountLabel})`,
      value: 'sub' as const,
    },
  ];

  return (
    // Figma 26652:31723: underline tabs with no rule below the row.
    <XStack
      testID="trading-view-indicator-scope-tabs"
      flexShrink={0}
      px="$5"
      gap="$5"
      mb="$2"
    >
      {tabs.map((tab, index) => (
        <TabBarItem
          key={tab.value}
          testID={`trading-view-indicator-scope-${tab.value}`}
          name={tab.value}
          label={tab.label}
          index={index}
          isFocused={value === tab.value}
          textSize="$bodyMdMedium"
          // Drop the item's page-padding offset (the row sets its own inset) and
          // keep the arrow cursor and unselectable label the full TabBar
          // container gives its items.
          tabItemStyle={{ ml: '$0', cursor: 'default', userSelect: 'none' }}
          onPress={() => onChange(tab.value)}
        />
      ))}
    </XStack>
  );
}

type ITradingViewIndicatorInstanceHandler = (indicatorId: string) => void;

function TradingViewIndicatorSidebarItem({
  indicator,
  label,
  selected,
  canAddInstance,
  onSelect,
  onToggle,
  onAddInstance,
  onRemoveInstance,
}: {
  indicator: ITradingViewSettingsMockIndicator;
  label: string;
  selected: boolean;
  canAddInstance: boolean;
  onSelect: (indicatorId: string) => void;
  onToggle: (indicatorId: string, active: boolean) => void;
  onAddInstance?: ITradingViewIndicatorInstanceHandler;
  onRemoveInstance?: ITradingViewIndicatorInstanceHandler;
}) {
  const intl = useIntl();
  const [hovered, setHovered] = useState(false);
  const isAddedInstance = indicator.instanceOf !== undefined;
  // An indicator's own row adds another instance of it; a row that was added
  // can be removed again.
  const instanceAction = isAddedInstance ? onRemoveInstance : onAddInstance;
  const showInstanceAction =
    Boolean(instanceAction) &&
    (selected || hovered) &&
    (isAddedInstance || canAddInstance);

  return (
    <YStack
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <DesktopTabItem
        testID={`trading-view-indicator-sidebar-${indicator.id}`}
        size="small"
        selected={selected}
        gap="$2"
        onPress={() => onSelect(indicator.id)}
      >
        <Checkbox
          testID={`trading-view-indicator-sidebar-toggle-${indicator.id}`}
          value={indicator.active}
          containerProps={{ py: '$0', alignItems: 'center' }}
          onChange={(checked) => onToggle(indicator.id, Boolean(checked))}
        />
        <SizableText flex={1} numberOfLines={1} size="$bodyMd" color="$text">
          {label}
        </SizableText>
        {showInstanceAction ? (
          <IconButton
            testID={`trading-view-indicator-sidebar-${
              isAddedInstance ? 'remove' : 'add'
            }-${indicator.id}`}
            size="small"
            variant="tertiary"
            icon={isAddedInstance ? 'DeleteOutline' : 'PlusSmallOutline'}
            iconSize="$4"
            title={intl.formatMessage({
              id: isAddedInstance
                ? ETranslations.global_remove
                : ETranslations.global_add,
            })}
            // The button sits in the row's own padding, so the row keeps its
            // height.
            m="$-1"
            p="$1"
            flexShrink={0}
            onPress={(event) => {
              // Keeps the press from also selecting the row underneath.
              event.stopPropagation();
              instanceAction?.(indicator.id);
            }}
          />
        ) : null}
        <Icon
          name="ChevronRightSmallOutline"
          size="$4.5"
          color="$iconSubdued"
          flexShrink={0}
        />
      </DesktopTabItem>
    </YStack>
  );
}

export function TradingViewIndicatorSidebar({
  indicators,
  selectedIndicatorId,
  onSelect,
  onToggle,
  onAddInstance,
  onRemoveInstance,
}: {
  indicators: ITradingViewSettingsMockIndicator[];
  selectedIndicatorId: string;
  onSelect: (indicatorId: string) => void;
  onToggle: (indicatorId: string, active: boolean) => void;
  /** Adds another instance of a sub-indicator; rows offer it only when set. */
  onAddInstance?: ITradingViewIndicatorInstanceHandler;
  onRemoveInstance?: ITradingViewIndicatorInstanceHandler;
}) {
  return (
    <ScrollView
      testID="trading-view-indicator-sidebar"
      flex={1}
      height="100%"
      minHeight={0}
      contentContainerStyle={{ flexGrow: 1, px: '$3', py: '$4', gap: '$1' }}
    >
      {indicators.map((indicator, index) => {
        const previousIndicator = indicators[index - 1];
        const showGroupLabel =
          indicator.groupLabel &&
          indicator.groupLabel !== previousIndicator?.groupLabel;
        const supportsInstances = indicator.scope === 'sub';
        return (
          <YStack key={indicator.id} gap="$1">
            {showGroupLabel ? (
              <SizableText
                px="$2"
                pt={index === 0 ? '$0' : '$3'}
                pb="$1"
                size="$bodySm"
                color="$textSubdued"
              >
                {indicator.groupLabel}
              </SizableText>
            ) : null}
            <TradingViewIndicatorSidebarItem
              indicator={indicator}
              label={getTradingViewIndicatorInstanceLabel(
                indicators,
                indicator,
              )}
              selected={indicator.id === selectedIndicatorId}
              canAddInstance={canAddTradingViewIndicatorInstance(
                indicators,
                indicator,
              )}
              onSelect={onSelect}
              onToggle={onToggle}
              onAddInstance={supportsInstances ? onAddInstance : undefined}
              onRemoveInstance={
                supportsInstances ? onRemoveInstance : undefined
              }
            />
          </YStack>
        );
      })}
    </ScrollView>
  );
}
