import type { PropsWithChildren, ReactNode } from 'react';
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';

import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useReanimatedKeyboardAnimation } from '../../hooks/useKeyboardController';
import { OptimizationView } from '../../optimization';
import { Stack } from '../../primitives/Stack';

import {
  usePageFooterSafeAreaBottom,
  usePageFooterTabBarHeight,
  useSafeAreaBottom,
} from './hooks';
import { PageContext } from './PageContext';
import { FooterActions } from './PageFooterActions';

import type {
  IPageDirectFooterProps,
  IPageFooterProps,
  IPageFooterSafeAreaBottomMode,
} from './type';
import type { LayoutChangeEvent } from 'react-native';

// The default FooterActions already adds $5 (20) of bottom padding. Subtracting
// 10 preserves its existing visual gap above native system UI.
const DEFAULT_FOOTER_SAFE_BOTTOM_REDUCTION = 10;

const Placeholder = () => {
  const bottom = useSafeAreaBottom();
  const style = useMemo(() => ({ height: bottom }), [bottom]);
  return bottom > 0 ? <OptimizationView style={style} /> : null;
};

const PageFooterContainer = ({
  children,
  keyboardAnimationDisabled,
  hasDefaultFooterActions,
  safeAreaBottomMode,
}: PropsWithChildren & {
  keyboardAnimationDisabled: boolean;
  hasDefaultFooterActions: boolean;
  safeAreaBottomMode: IPageFooterSafeAreaBottomMode;
}) => {
  const footerSafeBottomHeight = usePageFooterSafeAreaBottom();
  const tabBarHeight = usePageFooterTabBarHeight();
  const { height: keyboardHeight, progress: keyboardProgress } =
    useReanimatedKeyboardAnimation();
  const containerOwnsSafeBottom = safeAreaBottomMode === 'container';

  const animatedStyle = useAnimatedStyle(() => {
    const keyboardOffset = keyboardAnimationDisabled
      ? 0
      : Math.max(Math.abs(keyboardHeight.value) - tabBarHeight, 0);
    const safeBottomHeight = containerOwnsSafeBottom
      ? footerSafeBottomHeight
      : 0;
    const adjustedSafeBottomHeight =
      hasDefaultFooterActions &&
      safeBottomHeight > DEFAULT_FOOTER_SAFE_BOTTOM_REDUCTION
        ? safeBottomHeight - DEFAULT_FOOTER_SAFE_BOTTOM_REDUCTION
        : safeBottomHeight;
    const safeBottomOffset = keyboardAnimationDisabled
      ? adjustedSafeBottomHeight
      : adjustedSafeBottomHeight * (1 - keyboardProgress.value);
    // Content-owned footers keep the raw inset in their children. Once the
    // keyboard covers that region, remove it from the parent's keyboard
    // movement so the inset is not counted twice.
    const contentSafeBottomCompensation =
      !keyboardAnimationDisabled && !containerOwnsSafeBottom
        ? footerSafeBottomHeight * keyboardProgress.value
        : 0;

    return {
      paddingBottom:
        keyboardOffset + safeBottomOffset - contentSafeBottomCompensation,
    };
  });

  return (
    <Animated.View style={platformEnv.isNative ? animatedStyle : undefined}>
      {children}
    </Animated.View>
  );
};

const COVERED_FOOTER_STYLE = { justifyContent: 'flex-end' } as const;
const KEYBOARD_ACCESSORY_STYLE = { left: 0, right: 0 } as const;
const KEYBOARD_BACKDROP_STYLE = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
} as const;

// A footer the keyboard covers. Its content keeps to the page's bottom while
// its zone grows to the top of the keyboard and the accessory on it, so the
// page above ends there.
const CoveredPageFooterContainer = ({
  children,
  keyboardAccessory,
  keyboardAnimationDisabled,
  hasDefaultFooterActions,
  safeAreaBottomMode,
}: PropsWithChildren & {
  keyboardAccessory: ReactNode;
  keyboardAnimationDisabled: boolean;
  hasDefaultFooterActions: boolean;
  safeAreaBottomMode: IPageFooterSafeAreaBottomMode;
}) => {
  const footerSafeBottomHeight = usePageFooterSafeAreaBottom();
  const tabBarHeight = usePageFooterTabBarHeight();
  const { height: keyboardHeight, progress: keyboardProgress } =
    useReanimatedKeyboardAnimation();
  const accessoryHeight = useSharedValue(0);
  const hasAccessory = !!keyboardAccessory;

  // The bottom padding PageFooterContainer has without a keyboard
  const safeBottomHeight =
    safeAreaBottomMode === 'container' ? footerSafeBottomHeight : 0;
  const paddingBottom =
    hasDefaultFooterActions &&
    safeBottomHeight > DEFAULT_FOOTER_SAFE_BOTTOM_REDUCTION
      ? safeBottomHeight - DEFAULT_FOOTER_SAFE_BOTTOM_REDUCTION
      : safeBottomHeight;

  const keyboardOffset = useDerivedValue(() =>
    keyboardAnimationDisabled
      ? 0
      : Math.max(Math.abs(keyboardHeight.value) - tabBarHeight, 0),
  );
  const zoneStyle = useAnimatedStyle(() => {
    const keyboardZone =
      keyboardOffset.value + (hasAccessory ? accessoryHeight.value : 0);
    return {
      paddingBottom,
      minHeight: keyboardOffset.value > 0 ? keyboardZone : 0,
    };
  });
  const backdropStyle = useAnimatedStyle(() => ({
    height: keyboardOffset.value,
  }));
  const accessoryStyle = useAnimatedStyle(() => {
    // With no keyboard under it, it stands under the content: on a wide
    // screen, and on Android's floating keyboard, up without taking any height
    const isUnderContent =
      keyboardAnimationDisabled ||
      (keyboardProgress.value > 0 && keyboardHeight.value === 0);
    if (isUnderContent) {
      return {
        position: 'relative',
        bottom: 0,
        opacity: 1,
        pointerEvents: 'box-none',
      };
    }
    // It leaves with the keyboard. It can be there without one, before the
    // keyboard is up and on Android for a moment after, and would then lie
    // over the footer's button: unseen, it must not take its presses
    const isOnKeyboard = keyboardOffset.value > 0;
    return {
      position: 'absolute',
      bottom: keyboardOffset.value,
      opacity: isOnKeyboard ? 1 : 0,
      pointerEvents: isOnKeyboard ? 'box-none' : 'none',
    };
  });
  const zoneStyles = useMemo(
    () => [COVERED_FOOTER_STYLE, zoneStyle],
    [zoneStyle],
  );
  const backdropStyles = useMemo(
    () => [KEYBOARD_BACKDROP_STYLE, backdropStyle],
    [backdropStyle],
  );
  const accessoryStyles = useMemo(
    () => [KEYBOARD_ACCESSORY_STYLE, accessoryStyle],
    [accessoryStyle],
  );
  const handleAccessoryLayout = useCallback(
    (event: LayoutChangeEvent) => {
      accessoryHeight.value = event.nativeEvent.layout.height;
    },
    [accessoryHeight],
  );

  return (
    <Animated.View style={zoneStyles}>
      {children}
      {platformEnv.isNativeIOS ? (
        // iOS draws its keyboard see-through: without the page's background
        // between them the content, its button above all, shows through the keys
        <Animated.View pointerEvents="none" style={backdropStyles}>
          <Stack flex={1} bg="$bgApp" />
        </Animated.View>
      ) : null}
      {hasAccessory ? (
        <Animated.View
          // Android reports its layout only unflattened
          collapsable={false}
          onLayout={handleAccessoryLayout}
          style={accessoryStyles}
        >
          {keyboardAccessory}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};

function PageFooterContext(props: IPageFooterProps) {
  const { footerRef } = useContext(PageContext);
  useLayoutEffect(() => {
    const footer = footerRef.current;
    footer.props = props;
    footer.notifyUpdate?.();
    return () => {
      if (footer.props === props) {
        footer.props = undefined;
        footer.notifyUpdate?.();
      }
    };
  }, [footerRef, props]);
  return null;
}

export function BasicPageFooter({
  directProps,
  onKeyboardLiftChange,
}: {
  directProps?: IPageDirectFooterProps;
  // Reports whether the footer rises to the keyboard's top (lifted above it,
  // or grown under it), which also shrinks the page ScrollView above it.
  onKeyboardLiftChange?: (isLifted: boolean) => void;
} = {}) {
  const { footerRef } = useContext(PageContext);
  const { gtMd } = useMedia();
  const [, setCount] = useState(0);
  const hasDirectFooter = !!directProps?.enabled;
  const registeredProps = footerRef.current.props;
  let footerProps = registeredProps;
  if (
    directProps &&
    (hasDirectFooter || footerRef.current.directFooterActive)
  ) {
    const { enabled: _enabled, ...directFooterProps } = directProps;
    footerProps = directFooterProps;
  }
  useLayoutEffect(() => {
    const footer = footerRef.current;
    const wasActive = !!footer.directFooterActive;
    footer.directFooterActive = hasDirectFooter;
    if (wasActive && !hasDirectFooter) {
      setCount((count) => count + 1);
    }
  }, [footerRef, hasDirectFooter]);

  useLayoutEffect(() => {
    const footer = footerRef.current;
    return () => {
      footer.directFooterActive = false;
    };
  }, [footerRef]);
  useLayoutEffect(() => {
    const footer = footerRef.current;
    const notifyUpdate = () => setCount((i) => i + 1);
    footer.notifyUpdate = notifyUpdate;
    // Pick up a registration committed before the footer subscribed.
    if (!hasDirectFooter && footer.props !== registeredProps) {
      notifyUpdate();
    }
    return () => {
      if (footer.notifyUpdate === notifyUpdate) {
        footer.notifyUpdate = undefined;
      }
    };
  }, [footerRef, hasDirectFooter, registeredProps]);

  const keyboardAnimationDisabled =
    !!footerProps?.disableKeyboardAnimation || gtMd;
  const isLiftedByKeyboard = !!footerProps && !keyboardAnimationDisabled;
  useEffect(() => {
    onKeyboardLiftChange?.(isLiftedByKeyboard);
  }, [isLiftedByKeyboard, onKeyboardLiftChange]);

  if (!footerProps) {
    return <Placeholder />;
  }

  const {
    children,
    disableKeyboardAnimation: _disableKeyboardAnimation,
    safeAreaBottomMode = 'container',
    coveredByKeyboard = false,
    keyboardAccessory,
    ...footerActionsProps
  } = footerProps;
  const hasDefaultFooterActions = !children;
  const content = children || <FooterActions {...footerActionsProps} />;

  if (platformEnv.isNative && coveredByKeyboard) {
    return (
      <CoveredPageFooterContainer
        keyboardAccessory={keyboardAccessory}
        keyboardAnimationDisabled={keyboardAnimationDisabled}
        hasDefaultFooterActions={hasDefaultFooterActions}
        safeAreaBottomMode={safeAreaBottomMode}
      >
        {content}
      </CoveredPageFooterContainer>
    );
  }

  return (
    <PageFooterContainer
      keyboardAnimationDisabled={keyboardAnimationDisabled}
      hasDefaultFooterActions={hasDefaultFooterActions}
      safeAreaBottomMode={safeAreaBottomMode}
    >
      {content}
      {keyboardAccessory}
    </PageFooterContainer>
  );
}

export const PageFooter = memo(PageFooterContext);
