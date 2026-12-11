import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { SizableText, Stack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';

import { useEarnPhonePhase } from '../../earnPhoneRollout';

import {
  getLoanLtvAtTrackX,
  getLoanLtvLabelLeft,
  getLoanLtvTrackX,
} from './loanLtvDrag';
import {
  LOAN_LTV_STEP,
  isLoanLtvOverCap,
  stepLoanLtv,
} from './loanRouter.utils';
import { LOAN_BAR_SURFACES, useLoanToneColors } from './loanToneColors';

import type { ILoanLtvBarProps } from './loanLtvBar.types';
import type { AccessibilityActionEvent, LayoutChangeEvent } from 'react-native';

const THUMB_SIZE = 22;
const TRACK_HEIGHT = 6;
// The bar's press area, a finger's height with the track centred in it
const HIT_HEIGHT = 32;
const WALL_HEIGHT = 14;
const WALL_WIDTH = 2;
const CAP_ROW_HEIGHT = 18;
// Held, a soft ring this wide shows around the thumb
const HALO = 6;
// The thumb's centre stops half a thumb from each end
const INSET = THUMB_SIZE / 2;
// A drag starts once the finger moves this far sideways; up or down this
// far first, the touch is the page's scroll
const ACTIVE_OFFSET_X = 4;
const FAIL_OFFSET_Y = 10;
// The thumb counts as at Max LTV this close to it
const AT_CAP = 0.0005;
const THUMB_TOP = (HIT_HEIGHT - THUMB_SIZE) / 2;
const TRACK_TOP = (HIT_HEIGHT - TRACK_HEIGHT) / 2;
const WALL_TOP = (HIT_HEIGHT - WALL_HEIGHT) / 2;

const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

/**
 * The market position's LTV on the phone apps, as on the web: what is
 * borrowed there already, this loan in the color of the health factor it
 * leaves, and a thumb that moves in whole percents and stops at Max LTV.
 * Dragging it sets the loan, as typing does (P431); let go, the box holds
 * the loan the thumb showed. While a finger is on the bar the sheet holds
 * still: a drag never starts its swipe down (iOS) or its vertical close
 * (Android)
 */
export function LoanLtvBar({
  bar,
  isInert,
  tone,
  disabled,
  onChange,
  onSlideStart,
  onSlideEnd,
  valueText,
  capLabel,
  testID,
}: ILoanLtvBarProps) {
  const navigation = useAppNavigation();
  const surfaces =
    LOAN_BAR_SURFACES[useThemeVariant() === 'light' ? 'light' : 'dark'];
  const { fill } = useLoanToneColors();
  // Before the Loans phase the phone apps type the loan: no thumb
  const isDraggable = useEarnPhonePhase('loans');
  const [width, setWidth] = useState(0);
  const [labelWidth, setLabelWidth] = useState(0);
  const [dragValue, setDragValue] = useState<number>();

  // What the thumb and the loan draw from: none while the figures load or
  // where the market doesn't lend
  const live = isInert ? undefined : bar;
  const lower = live && !live.isPreview ? live.used : 0;
  const upper = Math.max(lower, live?.cap ?? 1);
  const isDisabled = Boolean(disabled) || !live || !isDraggable;

  // The gesture is built once per enabled state, so a re-render mid-drag
  // doesn't reset it: it reads the rest from here
  const latestRef = useRef({
    width,
    lower,
    upper,
    isDisabled,
    navigation,
    onChange,
    onSlideStart,
    onSlideEnd,
  });
  latestRef.current = {
    width,
    lower,
    upper,
    isDisabled,
    navigation,
    onChange,
    onSlideStart,
    onSlideEnd,
  };
  const draggingRef = useRef(false);
  const lastRef = useRef<number | undefined>(undefined);
  const isHeldRef = useRef(false);

  const holdSheet = useCallback((isHeld: boolean) => {
    if (isHeldRef.current === isHeld) return;
    isHeldRef.current = isHeld;
    // The modal's own gestures read the screen on top: false there keeps
    // the sheet from moving (react-native-screens, both platforms)
    latestRef.current.navigation.setOptions({ gestureEnabled: !isHeld });
  }, []);
  const valueAt = useCallback((x: number) => {
    const latest = latestRef.current;
    return getLoanLtvAtTrackX({
      x,
      width: latest.width,
      inset: INSET,
      lower: latest.lower,
      upper: latest.upper,
    });
  }, []);
  const moveTo = useCallback(
    (x: number) => {
      const value = valueAt(x);
      if (value === lastRef.current) return;
      lastRef.current = value;
      setDragValue(value);
      latestRef.current.onChange(value, false);
    },
    [valueAt],
  );
  // Let go (or taken away by the system): the last value is final, as on
  // the web. Disabled meanwhile, nothing is
  const finish = useCallback(() => {
    holdSheet(false);
    const wasDragging = draggingRef.current;
    const last = lastRef.current;
    draggingRef.current = false;
    lastRef.current = undefined;
    setDragValue(undefined);
    if (!wasDragging) return;
    const latest = latestRef.current;
    if (last !== undefined && !latest.isDisabled) latest.onChange(last, true);
    latest.onSlideEnd?.();
  }, [holdSheet]);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .runOnJS(true)
      .enabled(!isDisabled)
      .activeOffsetX([-ACTIVE_OFFSET_X, ACTIVE_OFFSET_X])
      .failOffsetY([-FAIL_OFFSET_Y, FAIL_OFFSET_Y])
      .onBegin(() => {
        holdSheet(true);
      })
      .onStart((event) => {
        draggingRef.current = true;
        latestRef.current.onSlideStart?.();
        moveTo(event.x);
      })
      .onUpdate((event) => {
        moveTo(event.x);
      })
      .onFinalize(() => {
        finish();
      });
    // A tap sets the LTV where it lands
    const tap = Gesture.Tap()
      .runOnJS(true)
      .enabled(!isDisabled)
      .onEnd((event, success) => {
        if (!success || latestRef.current.isDisabled) return;
        latestRef.current.onChange(valueAt(event.x), true);
      });
    return Gesture.Race(pan, tap);
  }, [finish, holdSheet, isDisabled, moveTo, valueAt]);

  // Disabled mid-drag (a press started, the market's figures went), or gone
  // with the form: the drag ends and the sheet moves again
  useEffect(() => {
    if (isDisabled && (draggingRef.current || isHeldRef.current)) finish();
  }, [finish, isDisabled]);
  useEffect(
    () => () => {
      if (isHeldRef.current) {
        isHeldRef.current = false;
        latestRef.current.navigation.setOptions({ gestureEnabled: true });
      }
      if (draggingRef.current) {
        draggingRef.current = false;
        latestRef.current.onSlideEnd?.();
      }
    },
    [],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  }, []);
  const handleLabelLayout = useCallback((event: LayoutChangeEvent) => {
    setLabelWidth(event.nativeEvent.layout.width);
  }, []);
  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (isDisabled || !live) return;
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      onChange(
        stepLoanLtv(live.value, {
          step: LOAN_LTV_STEP,
          direction,
          lower,
          upper,
        }),
        true,
      );
    },
    [isDisabled, live, lower, onChange, upper],
  );

  const isDragging = dragValue !== undefined;
  const shown = dragValue ?? live?.value ?? 0;
  // Where the market doesn't lend, the position as it stands
  let used = 0;
  if (live && !live.isPreview) {
    used = live.used;
  } else if (isInert && bar && !bar.isPreview) {
    used = bar.used;
  }
  const overCap = isLoanLtvOverCap(shown, live?.cap);
  const isAtCap =
    live?.cap !== undefined && !overCap && Math.abs(shown - live.cap) < AT_CAP;
  const loanColor = overCap ? fill.critical : fill[tone];
  const xOf = (value: number) =>
    getLoanLtvTrackX({ value, width, inset: INSET });
  // The part of the track between two values; from 0 or to 1 it reaches the
  // track's end
  const part = (from: number, to: number, color: string, opacity = 1) => (
    <Stack
      position="absolute"
      top={0}
      bottom={0}
      left={from <= 0 ? 0 : xOf(from)}
      right={to >= 1 ? 0 : width - xOf(to)}
      backgroundColor={color}
      opacity={opacity}
    />
  );
  const thumbX = xOf(shown);
  const accessibilityValue = {
    min: Math.round(lower * 100),
    max: Math.round(upper * 100),
    // A loan typed past the wall reads out its real LTV in the text
    now: Math.round(Math.min(shown, upper) * 100),
    text: valueText,
  };

  return (
    <View testID={testID}>
      <GestureDetector gesture={gesture}>
        <View
          onLayout={handleLayout}
          style={{ height: HIT_HEIGHT }}
          accessible
          accessibilityRole="adjustable"
          accessibilityValue={accessibilityValue}
          accessibilityState={{ disabled: isDisabled }}
          accessibilityActions={ACCESSIBILITY_ACTIONS}
          onAccessibilityAction={handleAccessibilityAction}
        >
          <Stack
            pointerEvents="none"
            position="absolute"
            top={TRACK_TOP}
            left={0}
            right={0}
            h={TRACK_HEIGHT}
            borderRadius={TRACK_HEIGHT / 2}
            overflow="hidden"
            backgroundColor={surfaces.track}
          >
            {width > 0 && live?.cap !== undefined
              ? // Past Max LTV the loan can't go: the track dims
                part(live.cap, 1, surfaces.locked)
              : null}
            {width > 0 &&
            live?.liquidation !== undefined &&
            live.liquidation < 1
              ? part(live.liquidation, 1, fill.critical, 0.45)
              : null}
            {width > 0 && used > 0
              ? // What is borrowed in the market already
                part(0, used, surfaces.used)
              : null}
            {width > 0 && live && shown > used
              ? part(used, shown, loanColor)
              : null}
          </Stack>
          {width > 0 && live?.cap !== undefined ? (
            // The wall the thumb stops at
            <Stack
              pointerEvents="none"
              position="absolute"
              top={WALL_TOP}
              left={xOf(live.cap) - WALL_WIDTH / 2}
              w={WALL_WIDTH}
              h={WALL_HEIGHT}
              borderRadius={1}
              backgroundColor={surfaces.wall}
            />
          ) : null}
          {width > 0 && live && isDraggable ? (
            <>
              {isDragging ? (
                <Stack
                  pointerEvents="none"
                  position="absolute"
                  top={THUMB_TOP - HALO}
                  left={thumbX - THUMB_SIZE / 2 - HALO}
                  w={THUMB_SIZE + HALO * 2}
                  h={THUMB_SIZE + HALO * 2}
                  borderRadius={(THUMB_SIZE + HALO * 2) / 2}
                  backgroundColor={surfaces.halo}
                />
              ) : null}
              <Stack
                testID={testID ? `${testID}-thumb` : undefined}
                pointerEvents="none"
                position="absolute"
                top={THUMB_TOP}
                left={thumbX - THUMB_SIZE / 2}
                w={THUMB_SIZE}
                h={THUMB_SIZE}
                borderRadius={THUMB_SIZE / 2}
                backgroundColor={surfaces.thumb}
                // Held, the thumb grows a little under the finger
                scale={isDragging ? 1.1 : 1}
                // Its edge on a light track, and a soft shadow under it
                borderWidth={StyleSheet.hairlineWidth}
                borderColor="$borderSubdued"
                shadowColor="#000000"
                shadowOffset={{ width: 0, height: 1 }}
                shadowOpacity={0.3}
                shadowRadius={3}
              />
            </>
          ) : null}
        </View>
      </GestureDetector>
      {/* Under the wall, its figure, brighter once the thumb is at it. The
          line keeps its room while the figures load, so nothing moves once
          they are in */}
      {isInert ? null : (
        <View style={{ height: CAP_ROW_HEIGHT }} pointerEvents="none">
          {width > 0 && live?.cap !== undefined && capLabel ? (
            <SizableText
              onLayout={handleLabelLayout}
              position="absolute"
              top={0}
              left={getLoanLtvLabelLeft({
                at: live.cap,
                width,
                inset: INSET,
                labelWidth,
              })}
              // Placed once its width is known
              opacity={labelWidth > 0 ? 1 : 0}
              size="$bodySm"
              color={isAtCap ? '$text' : '$textSubdued'}
              numberOfLines={1}
            >
              {capLabel}
            </SizableText>
          ) : null}
        </View>
      )}
    </View>
  );
}
