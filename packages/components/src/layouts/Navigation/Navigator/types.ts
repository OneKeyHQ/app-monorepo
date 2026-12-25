import type { ComponentType, ReactElement, ReactNode } from 'react';

import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import type { IActionListSection } from '../../../actions';
import type { IKeyOfIcons } from '../../../primitives';
import type { NavigationProp, RouteProp } from '@react-navigation/core';
import type {
  ParamListBase,
  StackNavigationState,
} from '@react-navigation/routers';
import type {
  Animated,
  ImageSourcePropType,
  NativeSyntheticEvent,
  StyleProp,
  ViewStyle,
} from 'react-native';

// Native bottom tabs icon type (for react-native-bottom-tabs)
// ImageSourcePropType: for static images using require() or { uri: string }
// { sfSymbol: string }: for SF Symbols on iOS
// { iconName: IKeyOfIcons } | IKeyOfIcons: for packaged OneKeyIcons resources
export type INativeTabBarIcon =
  | ImageSourcePropType
  | { sfSymbol: string }
  | { iconName: IKeyOfIcons }
  | IKeyOfIcons;

export type ICommonScreenOptions = {
  headerShown?: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export type IScreenOptionsInfo<T extends string> = {
  route: RouteProp<any>;
  navigation: any;
};

export interface ITabSubNavigatorConfig<
  RouteName extends string,
  P extends ParamListBase = ParamListBase,
> extends ICommonNavigatorConfig<RouteName, P> {
  translationId?: ETranslations;
  headerShown?: boolean;
  // Web: below the md breakpoint the page draws its own header (the tab
  // pages' small-screen header), so the stack header starts hidden there
  // rather than showing blank until the page loads and hides it.
  inPageHeaderOnSmallScreen?: boolean;
  disable?: boolean;
}

// Wraps a tab's own stack navigator (React Navigation's navigator `layout`),
// so a tab can lay a second column beside its screens. Only the props both
// the native and the JS stack pass are typed, since type checking resolves
// the JS stack while native builds run the native one.
export type ITabStackNavigatorLayout = (props: {
  state: StackNavigationState<ParamListBase>;
  descriptors: Record<
    string,
    {
      navigation: NavigationProp<ParamListBase>;
      route: RouteProp<ParamListBase>;
    }
  >;
  children: ReactNode;
}) => ReactElement;

export interface ITabNavigatorConfig<RouteName extends string> {
  name: RouteName;
  tabBarIcon: (focused?: boolean) => IKeyOfIcons;
  /** Native tab bar icon for react-native-bottom-tabs (iOS/Android only) */
  nativeTabBarIcon?: (props: { focused: boolean }) => INativeTabBarIcon;
  translationId: ETranslations;
  collapseSideBarTranslationId?: ETranslations;
  children: ITabSubNavigatorConfig<any, any>[] | null;
  /** Native only: wraps the tab's stack navigator. */
  navigatorLayout?: ITabStackNavigatorLayout;
  freezeOnBlur?: boolean;
  disable?: boolean;
  hidden?: boolean;
  /** Hide icon in tab bar but keep the tab functional */
  hiddenIcon?: boolean;
  inMoreAction?: boolean;
  rewrite?: string;
  /** with exact property set to true, current screen will ignore the parent screen's path config */
  exact?: boolean;
  tabBarStyle?: Animated.WithAnimatedValue<StyleProp<ViewStyle>>;
  actionList?: IActionListSection[];
  shortcutKey?: EShortcutEvents;
  tabbarOnPress?: () => void;
  onPressWhenSelected?: () => void;
  trackId?: string;
  hideOnTabBar?: boolean;
}

export interface ICommonNavigatorConfig<
  RouteName extends string,
  P extends ParamListBase,
> {
  name: RouteName;
  component: (() => JSX.Element) | ComponentType<any>;
  rewrite?: string;
  /** with exact property set to true, current screen will ignore the parent screen's path config */
  exact?: boolean;
  options?:
    | ICommonScreenOptions
    | ((props: {
        route: RouteProp<P, RouteName>;
        navigation: any;
      }) => ICommonScreenOptions);
}

export interface ITabSubStackNavigatorProps {
  config: ITabSubNavigatorConfig<string, any>[] | null;
  /**
   * Header style for screens pushed above the first one. `modal` gives them
   * the opaque modal-stack header, for panes that host modal routes (the
   * Settings split layout). Native only; defaults to `tab`.
   */
  pushedScreenPresentation?: 'tab' | 'modal';
  // Set only on a tab's root stack. Stacks nested in a modal already sit inside
  // the modal's own horizontal safe area, so this would inset them twice.
  applyHorizontalSafeArea?: boolean;
  /** Native only: wraps this stack navigator. */
  navigatorLayout?: ITabStackNavigatorLayout;
}

export interface ITabNavigatorExtraConfig<RouteName extends string> {
  name: RouteName;
  children: ITabSubNavigatorConfig<any, any>[];
  freezeOnBlur?: boolean;
}

// A round button the native tab bar draws above itself while the system shows
// it as a vertical bar (the iPhone Duo side strip). iOS only.
export interface ITabBarSideAccessory {
  icon: ImageSourcePropType | { iconName: IKeyOfIcons } | IKeyOfIcons;
  label: string;
  onPress: () => void;
}

// The native tab bar's left drawer: it pushes the whole tab container, tab
// bar included, and owns the motion and gestures. iOS and Android only.
export interface ITabBarDrawer {
  renderContent: () => ReactNode;
  open: boolean;
  // A finished user open or close; mirror it into `open`.
  onOpenChange: (open: boolean) => void;
  // Opening swipes, for root screens only.
  swipeEnabled?: boolean;
  // Visual progress (0 closed, 1 open) on every frame the drawer moves; a
  // Reanimated `useEvent` handler runs it on the UI thread.
  onProgress?: (
    event: NativeSyntheticEvent<Readonly<{ progress: number }>>,
  ) => void;
}

export interface ITabNavigatorProps<RouteName extends string> {
  config: ITabNavigatorConfig<RouteName>[];
  extraConfig?: ITabNavigatorExtraConfig<RouteName>;
  showTabBar?: boolean;
  bottomMenu: ReactElement;
  // Drawn over the icon of the desktop rail's device tab.
  deviceTabBadge?: ReactElement;
  webPageTabBar: ReactElement;
  // Web only: drawn above the tab row of the mobile bottom tab bar, so it
  // takes layout space from the screens instead of covering them.
  mobileTabBarAccessory?: ReactElement;
  sideAccessory?: ITabBarSideAccessory;
  drawer?: ITabBarDrawer;
}
