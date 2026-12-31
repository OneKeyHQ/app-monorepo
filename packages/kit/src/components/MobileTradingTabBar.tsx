import {
  type ComponentRef,
  type ReactNode,
  createContext,
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useWindowDimensions } from 'react-native';
import Animated, {
  type SharedValue,
  interpolateColor,
  useAnimatedStyle,
} from 'react-native-reanimated';

import type { IXStackProps, YStack } from '@onekeyhq/components';
import {
  SizableText,
  XStack,
  useScrollContentTabBarOffset,
  useTheme,
} from '@onekeyhq/components';
import { AnimatedTabIndicator } from '@onekeyhq/components/src/composite/TabBar/AnimatedTabIndicator';

import {
  ScrollableFilterBar,
  useScrollableFilterBar,
} from './ScrollableFilterBar';

export const MOBILE_TRADING_TAB_STYLE = {
  textSize: '$headingSm',
  gap: '$4',
  indicatorHeight: 1.5,
} as const;

export const MOBILE_TRADING_TAB_BAR_PROPS = {
  bg: '$bgApp',
  borderBottomWidth: '$px',
  borderBottomColor: '$borderSubdued',
} as const;

// Keep the selected label clear of the scroll bar's leading gradient.
const TAB_SCROLL_LAYOUT = {
  SCROLL_OFFSET_ADJUSTMENT: 20,
  LEFT_GRADIENT_THRESHOLD: 2,
};

export type IMobileTradingTabProgress<T extends string = string> = {
  tabs: readonly T[];
  indexDecimal: SharedValue<number>;
};

type ITabLayout = { x: number; width: number };
const TabProgressContext = createContext<{
  progress: IMobileTradingTabProgress;
  onLayout: (id: string, layout: ITabLayout) => void;
  indicatorReady: boolean;
} | null>(null);

export function MobileTradingTabBar({
  selectedItemId,
  progress,
  inset,
  children,
}: {
  selectedItemId: string;
  progress?: IMobileTradingTabProgress;
  inset?: '$4' | '$5';
  children: ReactNode;
}) {
  const [layouts, setLayouts] = useState<Record<string, ITabLayout>>({});
  const onLayout = useCallback((id: string, { x, width }: ITabLayout) => {
    if (width <= 0) return;
    setLayouts((prev) =>
      prev[id]?.x === x && prev[id]?.width === width
        ? prev
        : { ...prev, [id]: { x, width } },
    );
  }, []);
  const itemsLayout = useMemo(() => {
    if (!progress || !progress.tabs.every((id) => layouts[id])) return [];
    return progress.tabs.map((id) => layouts[id]);
  }, [layouts, progress]);
  const context = useMemo(
    () =>
      progress
        ? { progress, onLayout, indicatorReady: itemsLayout.length > 0 }
        : null,
    [progress, onLayout, itemsLayout.length],
  );
  return (
    <ScrollableFilterBar
      selectedItemId={selectedItemId}
      itemGap={MOBILE_TRADING_TAB_STYLE.gap}
      layoutConstants={TAB_SCROLL_LAYOUT}
      contentContainerStyle={inset ? { pl: inset, pr: inset } : undefined}
    >
      <TabProgressContext.Provider value={context}>
        {children}
      </TabProgressContext.Provider>
      {progress && itemsLayout.length ? (
        <AnimatedTabIndicator
          itemsLayout={itemsLayout}
          indexDecimal={progress.indexDecimal}
          height={MOBILE_TRADING_TAB_STYLE.indicatorHeight}
          color="borderActive"
        />
      ) : null}
    </ScrollableFilterBar>
  );
}

// These panels sit at the end of a vertical ScrollView. When a shorter tab
// replaces a long list, keep the current scroll offset reachable in the same
// commit. Measuring after the switch is too late: iOS has already clamped it.
export function useMobileTradingTabs<T extends string>(
  initialTab: T,
  bottomInset = 0,
  hidden = false,
) {
  const ref = useRef<ComponentRef<typeof YStack>>(null);
  const { width, height } = useWindowDimensions();
  const tabBarHeight = useScrollContentTabBarOffset() ?? 0;
  const [selection, setSelection] = useState({
    tab: initialTab,
    minHeight: 0,
    previewMinHeight: 0,
    width,
    height,
  });
  // Only the tab survives an unmounted pager. Its scroll offset is gone.
  useLayoutEffect(() => {
    if (hidden) {
      setSelection((prev) =>
        prev.minHeight || prev.previewMinHeight
          ? { ...prev, minHeight: 0, previewMinHeight: 0 }
          : prev,
      );
    }
  }, [hidden]);
  const viewportHeight = Math.max(0, height - tabBarHeight - bottomInset);
  const measureVisibleHeight = useCallback(() => {
    const rect = ref.current?.getBoundingClientRect();
    // The outgoing page can still be scrolled deep into its content during a swipe.
    return rect?.height
      ? Math.max(0, Math.min(rect.height, viewportHeight - rect.top))
      : undefined;
  }, [viewportHeight]);
  const onSwipeStart = useCallback(() => {
    const previewMinHeight = measureVisibleHeight() ?? 0;
    setSelection((prev) => ({
      ...prev,
      minHeight:
        prev.width === width && prev.height === height ? prev.minHeight : 0,
      previewMinHeight,
      width,
      height,
    }));
  }, [measureVisibleHeight, width, height]);
  const setActiveTab = useCallback(
    (tab: T) => {
      const minHeight = measureVisibleHeight();
      setSelection((prev) =>
        prev.tab === tab
          ? prev
          : {
              tab,
              // Fabric can briefly return an empty rect during selection.
              minHeight:
                minHeight ??
                (prev.width === width && prev.height === height
                  ? prev.previewMinHeight
                  : 0),
              // The old page is still on screen while the track settles.
              previewMinHeight:
                prev.width === width && prev.height === height
                  ? prev.minHeight
                  : 0,
              width,
              height,
            },
      );
    },
    [width, height, measureVisibleHeight],
  );

  const sameViewport = selection.width === width && selection.height === height;
  return {
    activeTab: selection.tab,
    setActiveTab,
    pagerProps: {
      pagerRef: ref,

      onSwipeStart,
      // Once selected, a short page needs at most one viewport. Including the
      // old scroll depth would put its centered empty state below the fold.
      minHeight: sameViewport
        ? Math.min(selection.minHeight, viewportHeight)
        : 0,
      previewMinHeight: sameViewport ? selection.previewMinHeight : 0,
    },
  };
}

function TradingTabLabel({
  indexDecimal,
  index,
  count,
  label,
}: {
  indexDecimal: SharedValue<number>;
  index: number;
  count: number;
  label: string;
}) {
  const theme = useTheme();
  const active = theme.text.val;
  const inactive = theme.textSubdued.val;
  const style = useAnimatedStyle(() => {
    const position = Math.max(0, Math.min(indexDecimal.value, count - 1));
    return {
      color: interpolateColor(
        Math.min(1, Math.abs(position - index)),
        [0, 1],
        [active, inactive],
      ),
    };
  });
  return <Animated.Text style={style}>{label}</Animated.Text>;
}

export const MobileTradingTabBarItem = memo(
  ({
    id,
    label,
    height,
    pt = '$2',
    pb = '$2',
    isFocused,
    onPress,
    testID,
  }: {
    id: string;
    label: string;
    height?: number;
    pt?: IXStackProps['pt'];
    pb?: IXStackProps['pb'];
    isFocused: boolean;
    onPress: () => void;
    testID?: string;
  }) => {
    const { handleItemLayout } = useScrollableFilterBar();
    const animation = useContext(TabProgressContext);
    return (
      <XStack
        onLayout={(event) => {
          handleItemLayout(id, event);
          animation?.onLayout(id, event.nativeEvent.layout);
        }}
        testID={testID}
        accessibilityRole="tab"
        accessibilityState={{ selected: isFocused }}
        height={height}
        alignItems="center"
        pt={pt}
        pb={pb}
        flexShrink={0}
        borderBottomWidth={MOBILE_TRADING_TAB_STYLE.indicatorHeight}
        borderBottomColor={
          isFocused && !animation?.indicatorReady
            ? '$borderActive'
            : 'transparent'
        }
        onPress={onPress}
        cursor="pointer"
      >
        <SizableText
          size={MOBILE_TRADING_TAB_STYLE.textSize}
          numberOfLines={1}
          textTransform="none"
          letterSpacing={0}
          color={isFocused ? '$text' : '$textSubdued'}
          pr="$0.5"
        >
          {animation ? (
            <TradingTabLabel
              indexDecimal={animation.progress.indexDecimal}
              index={animation.progress.tabs.indexOf(id)}
              count={animation.progress.tabs.length}
              label={label}
            />
          ) : (
            label
          )}
        </SizableText>
      </XStack>
    );
  },
);

MobileTradingTabBarItem.displayName = 'MobileTradingTabBarItem';

export type ITradingTabsProps<T extends string> = {
  tabs: readonly T[];
  activeTab: T;
  getLabel: (tab: T) => string;
  onTabChange: (tab: T) => void;
  autoHeight?: ReturnType<typeof useMobileTradingTabs<T>>['pagerProps'] & {
    pageInset?: '$5';
  };
  inset?: '$4' | '$5';
  barHeight?: number;
  trailing?: ReactNode;
  swipeEnabled?: boolean;
  /** Native retains every page. Opt into the same behavior on the web pager. */
  keepPagesMounted?: boolean;
  children: (tab: T, isVisible: boolean) => ReactNode;
};
