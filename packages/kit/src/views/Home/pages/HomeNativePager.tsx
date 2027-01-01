import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { View } from 'react-native';

import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerRef,
  IAppPagerTabBarProps,
} from '@onekeyhq/kit/src/components/AppPager/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import type { ViewInstance } from 'react-native';
import type { CollapsiblePagerViewProps } from 'react-native-pager-view';

export type IHomeNativePagerProps = {
  ref?: Ref<IAppPagerRef>;
  tabs: { id: EHomeWalletTab; name: string; component: ReactNode }[];
  nativeTabBar?: CollapsiblePagerViewProps['nativeTabBar'];
  onNativeTabPress?: CollapsiblePagerViewProps['onNativeTabPress'];
  onNativeToolbarPress?: CollapsiblePagerViewProps['onNativeToolbarPress'];
  initialTabName?: string;
  headerHeightHint?: number;
  headerLayoutKey?: string;
  topOverlayHeightHint?: number;
  renderHeader: () => ReactNode;
  renderSubHeader?: () => ReactNode;
  topOverlay?: ReactNode;
  onTopScrollEdgeCapability?: (available: boolean) => void;
  topEdgeActive?: boolean;
  renderTabBar: (
    props: Omit<IAppPagerTabBarProps, 'tabNames'> & { topEdgeActive?: boolean },
  ) => ReactNode;
  onTabChange: (data: { tabName: string }) => void;
  onTabPrepare?: (data: { tabId: EHomeWalletTab }) => void;
};

export function HomeNativePager({
  ref,
  tabs,
  nativeTabBar,
  onNativeTabPress,
  onNativeToolbarPress,
  initialTabName,
  renderHeader,
  renderSubHeader,
  renderTabBar,
  onTabChange,
}: IHomeNativePagerProps) {
  const isRouteFocused = useIsFocused();
  const headerRef = useRef<ViewInstance>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  // The web pager normally measures in the next frame. On desktop the banner
  // and the sticky tabs need to move in the same paint when accounts change.
  useLayoutEffect(() => {
    const node = headerRef.current as unknown as HTMLElement | null;
    if (!node) return undefined;
    const measure = () => {
      const height = node.offsetHeight;
      if (height > 0) setHeaderHeight(height);
    };
    measure();
    // An explicit height replaces the pager's observer for child-only changes.
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [renderHeader]);

  return (
    <AppPager
      ref={ref}
      pages={tabs.map((tab) => ({
        key: tab.id,
        name: tab.name,
        children: tab.component,
      }))}
      initialTabName={initialTabName}
      webHeaderHeight={platformEnv.isDesktop ? headerHeight : undefined}
      renderHeader={
        platformEnv.isDesktop
          ? () => <View ref={headerRef}>{renderHeader()}</View>
          : renderHeader
      }
      renderSubHeader={renderSubHeader}
      renderTabBar={renderTabBar}
      nativeTabBar={nativeTabBar}
      onNativeTabPress={onNativeTabPress}
      onNativeToolbarPress={onNativeToolbarPress}
      onTabChange={onTabChange}
      isRouteFocused={isRouteFocused}
    />
  );
}
