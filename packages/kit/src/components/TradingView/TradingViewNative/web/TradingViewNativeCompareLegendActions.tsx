import { memo, useCallback, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { ActionList, Icon, IconButton, XStack } from '@onekeyhq/components';
import type { IActionListItemProps, IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  TRADING_VIEW_NATIVE_COMPARE_MODES,
  getTradingViewNativeCompareModeLabel,
} from '../compare/compareModeLabels';

import type {
  ITradingViewNativeCompareLegendAction,
  ITradingViewNativeCompareMode,
} from '../compare/types';
import type { ITradingViewNativeCompareLegendHitRegion } from '../utils/compareScene';

const MENU_PANEL_PROPS = { width: 180 };

function LegendActionButton({
  height,
  icon,
  label,
  onPress,
  testID,
}: {
  height: number;
  icon: IKeyOfIcons;
  label: string;
  onPress?: () => void;
  testID?: string;
}) {
  // The icon's `size` takes size tokens only: a number is dropped and the
  // icon falls back to 24px, so this row-bound size goes in as pixels.
  const iconSize = Math.min(16, height);
  const iconProps = useMemo(
    () => ({ width: iconSize, height: iconSize }),
    [iconSize],
  );
  return (
    <IconButton
      testID={testID}
      size="small"
      variant="tertiary"
      icon={icon}
      height={height}
      iconProps={iconProps}
      title={label}
      onPress={onPress}
      m="$0"
      px="$0.5"
      py="$0"
    />
  );
}

/**
 * Hide, display mode and remove for the compared symbol whose legend row is
 * under the pointer, at the row's end, as TradingView offers on its legend.
 * Lies over the row while it shows, and goes once the pointer leaves it with
 * no menu of its open.
 */
export const TradingViewNativeCompareLegendActions = memo(
  ({
    borderColor,
    hidden,
    mode,
    onAction,
    onLeave,
    region,
  }: {
    borderColor: string;
    hidden: boolean;
    mode: ITradingViewNativeCompareMode;
    onAction: (action: ITradingViewNativeCompareLegendAction) => void;
    onLeave: () => void;
    region: ITradingViewNativeCompareLegendHitRegion;
  }) => {
    const intl = useIntl();
    const cardRef = useRef<HTMLDivElement>(null);
    const isMenuOpenRef = useRef(false);
    const { key, rect } = region;
    const buttonHeight = Math.min(20, rect.height - 2);
    const modeItems = useMemo<IActionListItemProps[]>(
      () =>
        TRADING_VIEW_NATIVE_COMPARE_MODES.map((option) => ({
          label: getTradingViewNativeCompareModeLabel(intl, option),
          extra:
            option === mode ? (
              <Icon name="CheckLargeOutline" size="$4" color="$iconActive" />
            ) : undefined,
          onPress: () => onAction({ key, mode: option, type: 'mode' }),
          testID: `trading-view-native-compare-legend-mode-${option}`,
        })),
      [intl, key, mode, onAction],
    );
    const handleMenuOpenChange = useCallback(
      (isOpen: boolean) => {
        isMenuOpenRef.current = isOpen;
        // React counts the menu, rendered in a portal, as part of the card,
        // so the pointer moving onto it fires no mouse leave here. Ask the
        // page whether the pointer is on the card once the menu closes: a
        // display mode picked there moves the row out from under the card.
        if (!isOpen && !cardRef.current?.matches(':hover')) {
          onLeave();
        }
      },
      [onLeave],
    );
    const hideLabel = intl.formatMessage({
      id: hidden
        ? ETranslations.market_drawing_show__action
        : ETranslations.market_drawing_hide__action,
    });
    return (
      <div
        ref={cardRef}
        data-testid={`trading-view-native-compare-legend-${key}`}
        onMouseLeave={() => {
          if (!isMenuOpenRef.current) {
            onLeave();
          }
        }}
        style={{
          alignItems: 'center',
          // A card around the row and its buttons, as on TradingView.
          border: `1px solid ${borderColor}`,
          borderRadius: 4,
          boxSizing: 'border-box',
          display: 'flex',
          height: rect.height,
          left: rect.x - 1,
          position: 'absolute',
          top: rect.y,
          zIndex: 2,
        }}
      >
        {/* Keeps the row under the pointer while it moves to the buttons. */}
        <div style={{ height: '100%', width: rect.width }} />
        <XStack gap="$0.5" pr="$0.5" alignItems="center">
          <LegendActionButton
            height={buttonHeight}
            testID="trading-view-native-compare-legend-visibility"
            icon={hidden ? 'EyeOffOutline' : 'EyeOutline'}
            label={hideLabel}
            onPress={() => onAction({ key, type: 'toggleHidden' })}
          />
          <ActionList
            title={intl.formatMessage({
              id: ETranslations.market_chart_compare__title,
            })}
            items={modeItems}
            placement="bottom-start"
            floatingPanelProps={MENU_PANEL_PROPS}
            onOpenChange={handleMenuOpenChange}
            renderTrigger={
              <LegendActionButton
                height={buttonHeight}
                testID="trading-view-native-compare-legend-mode"
                icon="DotHorOutline"
                label={intl.formatMessage({ id: ETranslations.global_more })}
              />
            }
          />
          <LegendActionButton
            height={buttonHeight}
            testID="trading-view-native-compare-legend-remove"
            icon="CrossedSmallOutline"
            label={intl.formatMessage({ id: ETranslations.global_remove })}
            onPress={() => onAction({ key, type: 'remove' })}
          />
        </XStack>
      </div>
    );
  },
);

TradingViewNativeCompareLegendActions.displayName =
  'TradingViewNativeCompareLegendActions';
