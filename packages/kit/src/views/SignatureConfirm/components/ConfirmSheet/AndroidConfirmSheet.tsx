import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  restoreAndroidSoftInputMode,
  suspendAndroidSoftInputPan,
  useReanimatedKeyboardAnimation,
  useTheme,
} from '@onekeyhq/components';

import { ANDROID_SHEET_HANDLE_HEIGHT } from './ConfirmSheetHeight';
import {
  getConfirmSheetLeaveAction,
  isSingleBackAction,
} from './confirmSheetLeave';

import type { LayoutChangeEvent } from 'react-native';

// Material's modal bottom sheet (A1.1): attached to the bottom and running under the navigation bar, its top corners
// rounded, the drag handle on top, the page it opened on behind a scrim.
const SHEET_RADIUS = 28;
const HANDLE_WIDTH = 32;
const HANDLE_HEIGHT = 4;
const HANDLE_TOP = 12;
// On a wide screen the sheet keeps to Material's width, centered.
const SHEET_MAX_WIDTH = 640;
const SHEET_CURVE = Easing.bezier(0.32, 0.72, 0, 1);
const RISE = {
  duration: 400,
  easing: SHEET_CURVE,
  reduceMotion: ReduceMotion.System,
};
const LEAVE = {
  duration: 250,
  easing: SHEET_CURVE,
  reduceMotion: ReduceMotion.System,
};
const SETTLE = {
  damping: 50,
  stiffness: 500,
  reduceMotion: ReduceMotion.System,
};
// A drag down past a quarter of the sheet, or a flick, closes it.
const CLOSE_SHARE = 0.25;
const CLOSE_VELOCITY = 1000;

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill },
  sheet: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    alignSelf: 'center',
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    overflow: 'hidden',
  },
  handleStrip: { height: ANDROID_SHEET_HANDLE_HEIGHT, alignItems: 'center' },
  handle: {
    marginTop: HANDLE_TOP,
    width: HANDLE_WIDTH,
    height: HANDLE_HEIGHT,
    borderRadius: HANDLE_HEIGHT / 2,
  },
});

// Android has no native sheet that holds the confirmation's own pages, so it draws one around them.
export function AndroidConfirmSheet({ children }: { children: ReactNode }) {
  const navigation = useNavigation();
  const routeKey = useRoute().key;
  const theme = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { bottom: navigationBarHeight } = useSafeAreaInsets();
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  // How far the sheet sits below its place: off the screen until it is measured, then it rises from its own height.
  const offset = useSharedValue(windowHeight);
  const sheetHeight = useSharedValue(0);
  const hasRisenRef = useRef(false);
  const isLeavingRef = useRef(false);
  // The route is being taken away for good: nothing is held any more.
  const isRemovingRef = useRef(false);
  const laterBacksRef = useRef(0);

  // The window keeps still for the keyboard and the sheet rides on it instead (A2.1).
  useEffect(() => {
    suspendAndroidSoftInputPan();
    return () => restoreAndroidSoftInputMode();
  }, []);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { height } = event.nativeEvent.layout;
      sheetHeight.value = height;
      if (!hasRisenRef.current) {
        hasRisenRef.current = true;
        offset.value = height;
        offset.value = withTiming(0, RISE);
      }
    },
    [offset, sheetHeight],
  );

  // Every way out (back, ✕, the scrim, a drag, the request answered) removes the route; the sheet slides down first.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        const { action } = event.data;
        if (isLeavingRef.current) {
          // A further step back while the sheet slides down is held too, and goes on to the page under it once the
          // sheet has gone: left alone it would take the sheet at once and never reach that page.
          if (!isRemovingRef.current && isSingleBackAction(action)) {
            event.preventDefault();
            laterBacksRef.current += 1;
          }
          return;
        }
        event.preventDefault();
        isLeavingRef.current = true;
        const initialState =
          action.type === 'RESET' ? navigation.getState() : undefined;
        // Runs once the slide ends, and also when it is cut short: by a drag, which would leave the sheet where it is
        // with its request already given up, or by the sheet being taken away under it.
        const leave = () => {
          const leaveAction = getConfirmSheetLeaveAction({
            initialState,
            state: navigation.getState(),
            routeKey,
            action,
            laterBacks: laterBacksRef.current,
          });
          if (leaveAction) {
            isRemovingRef.current = true;
            navigation.dispatch(leaveAction);
          }
        };
        offset.value = withTiming(sheetHeight.value, LEAVE, () => {
          runOnJS(leave)();
        });
      }),
    [navigation, offset, routeKey, sheetHeight],
  );

  // Closing the sheet is going back from the request, which rejects it.
  const close = useCallback(() => navigation.goBack(), [navigation]);

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((event) => {
          offset.value = Math.max(0, event.translationY);
        })
        .onEnd((event) => {
          if (
            event.translationY > sheetHeight.value * CLOSE_SHARE ||
            event.velocityY > CLOSE_VELOCITY
          ) {
            runOnJS(close)();
          } else {
            offset.value = withSpring(0, SETTLE);
          }
        }),
    [close, offset, sheetHeight],
  );

  const scrimStyle = useAnimatedStyle(() => ({
    opacity:
      sheetHeight.value > 0
        ? interpolate(
            offset.value,
            [0, sheetHeight.value],
            [1, 0],
            Extrapolation.CLAMP,
          )
        : 0,
  }));
  // The keyboard rises from under the navigation bar, so the sheet lifts by only what shows above the bar.
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          offset.value -
          Math.max(0, Math.abs(keyboardHeight.value) - navigationBarHeight),
      },
    ],
  }));
  const sheetColorStyle = useMemo(
    () => ({ backgroundColor: theme.bgApp.val }),
    [theme.bgApp.val],
  );
  // The scrim is the app's backdrop, as its dialogs and sheets use.
  const scrimColorStyle = useMemo(
    () => ({ backgroundColor: theme.bgBackdrop.val }),
    [theme.bgBackdrop.val],
  );
  const handleColorStyle = useMemo(
    () => ({ backgroundColor: theme.neutral8.val }),
    [theme.neutral8.val],
  );

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.scrim, scrimColorStyle, scrimStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessible={false}
        />
      </Animated.View>
      <Animated.View
        onLayout={onLayout}
        style={[styles.sheet, sheetColorStyle, sheetStyle]}
      >
        <GestureDetector gesture={drag}>
          <View style={styles.handleStrip}>
            <View style={[styles.handle, handleColorStyle]} />
          </View>
        </GestureDetector>
        {children}
      </Animated.View>
    </View>
  );
}
