import type { PropsWithChildren } from 'react';
import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useMedia } from '@onekeyhq/components/src/hooks/useStyle';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useReanimatedKeyboardAnimation } from '../../hooks/useKeyboardController';
import { OptimizationView } from '../../optimization';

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

function PageFooterContext(props: IPageFooterProps) {
  const { footerRef } = useContext(PageContext);
  const wasDirectFooterActive = !!footerRef.current.directFooterActive;
  // oxlint-disable-next-line react/void-use-memo -- Preserve the registered footer's first-render props.
  useMemo(() => {
    // Preserve the registered footer's existing initialization path unless
    // the page is switching away from an active direct footer.
    if (!wasDirectFooterActive) {
      footerRef.current.props = props;
      footerRef.current.notifyUpdate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const footer = footerRef.current;
    if (!wasDirectFooterActive) return;
    // Do not expose props from an interrupted render while switching paths.
    footer.props = props;
    footer.notifyUpdate?.();
  }, [footerRef, props, wasDirectFooterActive]);

  useEffect(() => {
    footerRef.current.props = props;
    footerRef.current.notifyUpdate?.();
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      footerRef.current.props = undefined;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      footerRef.current.notifyUpdate?.();
    };
  }, [footerRef, props]);
  return null;
}

export function BasicPageFooter({
  directProps,
  onKeyboardLiftChange,
}: {
  directProps?: IPageDirectFooterProps;
  // Reports whether the footer lifts itself above the keyboard, which also
  // shrinks the page ScrollView above it.
  onKeyboardLiftChange?: (isLifted: boolean) => void;
} = {}) {
  const { footerRef } = useContext(PageContext);
  const { gtMd } = useMedia();
  const [, setCount] = useState(0);
  const hasDirectFooter = !!directProps?.enabled;
  let footerProps = footerRef.current.props;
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
  useEffect(() => {
    footerRef.current.notifyUpdate = () => {
      setCount((i) => i + 1);
    };
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      footerRef.current.notifyUpdate = undefined;
    };
  }, [footerRef]);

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
    ...footerActionsProps
  } = footerProps;
  const hasDefaultFooterActions = !children;

  return (
    <PageFooterContainer
      keyboardAnimationDisabled={keyboardAnimationDisabled}
      hasDefaultFooterActions={hasDefaultFooterActions}
      safeAreaBottomMode={safeAreaBottomMode}
    >
      {children || <FooterActions {...footerActionsProps} />}
    </PageFooterContainer>
  );
}

export const PageFooter = memo(PageFooterContext);
