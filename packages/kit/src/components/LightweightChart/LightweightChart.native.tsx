import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { NavigationContext } from '@react-navigation/core';
import { Canvas, Picture, Skia } from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Haptics, Stack } from '@onekeyhq/components';
import { HeaderScrollGestureContext } from '@onekeyhq/components/src/composite/HeaderScrollGestureContext';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION } from '../TradingView/TradingViewNative/chartConstants';
import {
  createTradingViewNativeSkiaCommandPicture,
  createTradingViewNativeSkiaFontForText,
  createTradingViewNativeSkiaResources,
} from '../TradingView/TradingViewNative/native/chartSkiaRenderer';
import {
  getTradingViewNativeSkiaDigitWidth,
  getTradingViewNativeSkiaPriceAxisLabelWidth,
} from '../TradingView/TradingViewNative/native/chartSkiaText';
import { useSkiaDerivedValue } from '../TradingView/TradingViewNative/native/useSkiaDerivedValue';

import { useChartConfig } from './hooks/useChartConfig';
import {
  buildNativeChartCrosshair,
  buildNativeChartScene,
  fitNativeScrubSessionLabels,
  formatNativeChartPrice,
  getNativeChartHover,
} from './native/chartScene';
import { useChartTypeface } from './native/useChartTypeface';

import type { ILightweightChartProps } from './types';

const FONT_FAMILY = platformEnv.isNativeAndroid ? 'sans-serif' : 'System';
const PULSE_DOT_RADIUS = 4;
const PULSE_DOT_SIZE = PULSE_DOT_RADIUS * 2;
const pulseStyles = StyleSheet.create({
  // Skia coordinates and Reanimated translateX are physical LTR; lock the
  // pulse overlay and clip box to LTR so RTL mirroring does not flip `left`.
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    direction: 'ltr',
  },
  clip: {
    position: 'absolute',
    overflow: 'hidden',
    direction: 'ltr',
  },
  anchor: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: PULSE_DOT_SIZE,
    height: PULSE_DOT_SIZE,
  },
  circle: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: PULSE_DOT_SIZE,
    height: PULSE_DOT_SIZE,
    borderRadius: PULSE_DOT_RADIUS,
  },
});

function useOptionalNavigationFocus() {
  const navigation = useContext(NavigationContext);
  const [isFocused, setIsFocused] = useState(
    () => navigation?.isFocused?.() ?? true,
  );
  useEffect(() => {
    if (!navigation?.addListener) {
      setIsFocused(true);
      return undefined;
    }
    setIsFocused(navigation.isFocused?.() ?? true);
    const unsubscribeFocus = navigation.addListener('focus', () =>
      setIsFocused(true),
    );
    const unsubscribeBlur = navigation.addListener('blur', () =>
      setIsFocused(false),
    );
    return () => {
      unsubscribeFocus();
      unsubscribeBlur();
    };
  }, [navigation]);
  return isFocused;
}

export function LightweightChart(
  props: ILightweightChartProps & { onSkiaError?: () => void },
) {
  const { height, onHover, onSkiaError, nativeScrubOptions, pulseLastPoint } =
    props;
  const { onScrubChange, onPlotWidthChange, onChartDrawn } = props;
  useEffect(() => () => onScrubChange?.(false), [onScrubChange]);
  const [width, setWidth] = useState(0);
  const chartConfig = useChartConfig(props);
  const config = useMemo(
    () => ({
      ...chartConfig,
      hideCrosshairPriceLabel: props.hideCrosshairPriceLabel,
      compactPriceAxis: props.compactPriceAxis,
      secondaryLineBlankSlots: props.secondaryLineBlankSlots,
    }),
    [
      chartConfig,
      props.compactPriceAxis,
      props.hideCrosshairPriceLabel,
      props.secondaryLineBlankSlots,
    ],
  );
  const fontSize = config.fontSize ?? 12;
  const { monospaceAxis } = props;
  const typeface = useChartTypeface(monospaceAxis);
  const axisFont = useMemo(
    () =>
      typeface
        ? Skia.Font(typeface, fontSize)
        : createTradingViewNativeSkiaFontForText({
            fontFamily: FONT_FAMILY,
            fontSize,
            locale: config.locale ?? 'en',
            requiredText: '0123456789$%.₀₁₂₃₄₅₆₇₈₉',
          }),
    [typeface, fontSize, config.locale],
  );
  const digitWidth = useMemo(
    () =>
      monospaceAxis && typeface
        ? axisFont.getGlyphWidths(axisFont.getGlyphIDs('0'))[0]
        : getTradingViewNativeSkiaDigitWidth(axisFont),
    [axisFont, monospaceAxis, typeface],
  );
  const labelFontSize = nativeScrubOptions?.largePrice ? 16 : 14;
  const labelCharacters = useMemo(() => {
    const text = [
      config.referenceLine?.title ?? '',
      ...Object.values(nativeScrubOptions?.labels ?? {}).map(
        (label) => `${label.time}${label.session ?? ''}${label.price ?? ''}`,
      ),
    ].join('');
    return Array.from(new Set(text.replaceAll(/\s/g, '')))
      .toSorted()
      .join('');
  }, [config.referenceLine?.title, nativeScrubOptions?.labels]);
  const labelFont = useMemo(
    () =>
      createTradingViewNativeSkiaFontForText({
        fontFamily: FONT_FAMILY,
        fontSize: labelFontSize,
        locale: config.locale ?? 'en',
        requiredText: labelCharacters,
      }),
    [config.locale, labelFontSize, labelCharacters],
  );
  // The tooltip's session row shares this font, so its words pick the font too.
  const sessionCharacters = useMemo(
    () =>
      Array.from(
        new Set(
          Object.values(nativeScrubOptions?.labels ?? {})
            .map((label) => label.session ?? '')
            .join(''),
        ),
      )
        .toSorted()
        .join(''),
    [nativeScrubOptions?.labels],
  );
  const inlineLabel = config.referenceLine?.inlineLabel?.text ?? '';
  const hoverZoneLabel = config.referenceLine?.hoverZone?.label ?? '';
  const timeFont = useMemo(
    () =>
      createTradingViewNativeSkiaFontForText({
        fontFamily: FONT_FAMILY,
        fontSize: 12,
        locale: config.locale ?? 'en',
        // The ellipsis ends a session row too long for the card.
        requiredText: `${config.referenceLine?.title ?? ''}${inlineLabel}${hoverZoneLabel}${sessionCharacters}…`,
      }),
    [
      config.locale,
      config.referenceLine?.title,
      inlineLabel,
      hoverZoneLabel,
      sessionCharacters,
    ],
  );
  const timeAxisFont = useMemo(() => {
    const locale =
      config.locale ?? Intl.DateTimeFormat().resolvedOptions().locale;
    return createTradingViewNativeSkiaFontForText({
      fontFamily: FONT_FAMILY,
      fontSize,
      locale,
      requiredText: new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(0),
    });
  }, [fontSize, config.locale]);
  const referenceFont = useMemo(
    () =>
      createTradingViewNativeSkiaFontForText({
        fontFamily: FONT_FAMILY,
        fontSize,
        locale: config.locale ?? 'en',
        requiredText: config.referenceLine?.title ?? '',
      }),
    [fontSize, config.locale, config.referenceLine?.title],
  );
  const scene = useMemo(() => {
    const measureCompactPrice = (text: string) => {
      const bounds = axisFont.measureText(text);
      const cellWidth = monospaceAxis ? Math.ceil(text.length * digitWidth) : 0;
      return Math.max(
        cellWidth,
        Math.ceil(bounds.width + Math.max(0, bounds.x)),
      );
    };
    // A fallback font can have a wider ellipsis. Reserve the wider badge
    // for both prices until the monospace face is ready.
    const last = config.data.at(-1);
    const ref = config.referenceLine;
    const boundPrice = ref?.axisLabelVisible
      ? ref.price
      : config.priceZone?.price;
    const fallbackWidth =
      monospaceAxis &&
      !typeface &&
      config.compactPriceAxis &&
      config.showLastValue &&
      last &&
      boundPrice !== undefined
        ? Math.max(
            measureCompactPrice(formatNativeChartPrice(last.value, config)),
            measureCompactPrice(formatNativeChartPrice(boundPrice, config)),
          )
        : 0;
    return buildNativeChartScene({
      config,
      width,
      height,
      measureText: (text, font) => {
        // Ink bounds vary even for a fixed-width face. Size the badge by its cells.
        if (font === 'priceAxis' && monospaceAxis && typeface) {
          return Math.ceil(text.length * digitWidth);
        }
        if (font === 'priceAxis' && config.compactPriceAxis) {
          return Math.max(fallbackWidth, measureCompactPrice(text));
        }
        if (font === 'priceAxis')
          return getTradingViewNativeSkiaPriceAxisLabelWidth(
            text,
            axisFont,
            digitWidth,
          );
        if (font === 'tradingLineLabel')
          return timeFont.measureText(text).width;
        const measureFont =
          font === 'referenceLineLabel' ? referenceFont : timeAxisFont;
        return measureFont.measureText(text).width;
      },
    });
  }, [
    config,
    width,
    height,
    axisFont,
    typeface,
    digitWidth,
    monospaceAxis,
    referenceFont,
    timeAxisFont,
    timeFont,
  ]);
  useEffect(() => {
    // An off-scale label can start listening after the plot has been measured.
    if (scene.plot.width > 0) onPlotWidthChange?.(scene.plot.width);
  }, [scene.plot.width, onPlotWidthChange]);
  const scrubOptions = useMemo(
    () =>
      fitNativeScrubSessionLabels(
        nativeScrubOptions,
        (text) => timeFont.measureText(text).width,
        scene.plot.width,
        (text) => labelFont.measureText(text).width,
      ),
    [nativeScrubOptions, timeFont, labelFont, scene.plot.width],
  );
  const { textSubduedColor, lineColor } = config.theme;
  const gridColor = config.horzLineColor ?? '#E5E5EA';
  const resources = useSkiaDerivedValue(
    () => {
      'worklet';
      return createTradingViewNativeSkiaResources({
        colors: {
          axisText: textSubduedColor,
          background: 'transparent',
          grid: gridColor,
          line: lineColor,
          up: lineColor,
          down: lineColor,
        },
        fontFamily: FONT_FAMILY,
        legendFont: labelFont,
        priceAxisTypeface: typeface,
        priceAxisFontSize: fontSize,
        timeAxisFontSize: fontSize,
        timeAxisFont,
        tradingLineLabelFont: timeFont,
        watermarkSvg: null,
      });
    },
    [],
    [
      textSubduedColor,
      lineColor,
      gridColor,
      labelFont,
      typeface,
      fontSize,
      timeAxisFont,
      timeFont,
    ],
    onSkiaError,
  );
  const active = useSharedValue(false);
  const touch = useSharedValue({ x: 0, y: 0 });
  const isScrubEnabled = Boolean(nativeScrubOptions);
  const isScrubInPlot = useDerivedValue(
    () =>
      isScrubEnabled &&
      active.value &&
      getNativeChartHover(scene, touch.value.x, touch.value.y).time !==
        undefined,
    [scene, isScrubEnabled],
  );
  const picture = useSkiaDerivedValue(
    () => {
      'worklet';
      const commands = isScrubInPlot.value
        ? scene.commands.filter((command) => {
            if (command.kind === 'roundRect')
              return command.customPaintId !== 'inlineLabel';
            if (command.kind === 'text')
              return command.customPaintId !== 'inlineLabelText';
            return (
              command.kind !== 'polyline' ||
              (command.customPaintId !== 'secondary' &&
                command.customPaintId !== 'secondaryZone')
            );
          })
        : scene.commands;
      return createTradingViewNativeSkiaCommandPicture({
        commands,
        customPaintStyles: scene.customPaintStyles,
        resources: resources.value,
        width,
        height,
      });
    },
    [resources, isScrubInPlot],
    [scene, width, height],
    onSkiaError,
  );
  const crosshair = useSkiaDerivedValue(
    () => {
      'worklet';
      const overlay = active.value
        ? buildNativeChartCrosshair(
            scene,
            touch.value.x,
            touch.value.y,
            scrubOptions,
            pulseLastPoint,
          )
        : { commands: [], customPaintStyles: scene.customPaintStyles };
      return createTradingViewNativeSkiaCommandPicture({
        ...overlay,
        resources: resources.value,
        width,
        height,
      });
    },
    [active, touch, resources],
    [scene, width, height, scrubOptions, pulseLastPoint],
    onSkiaError,
  );
  const hasLine = width > 0 && Boolean(scene.lastPoint);
  useAnimatedReaction(
    () => Boolean(onChartDrawn) && hasLine && Boolean(picture.value),
    (isDrawn, wasDrawn) => {
      if (!onChartDrawn || !isDrawn || wasDrawn) return;
      // Skia submits the picture before the next frame.
      requestAnimationFrame(() => runOnJS(onChartDrawn)(Date.now()));
    },
    [onChartDrawn, hasLine],
  );
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  const lastHapticTime = useRef<number | undefined>(undefined);
  const triggerSelectionHaptic = useCallback(() => {
    const now = Date.now();
    if (
      lastHapticTime.current === undefined ||
      now - lastHapticTime.current >= 50
    ) {
      Haptics.selection();
      lastHapticTime.current = now;
    }
  }, []);
  const reportHover = useCallback(
    (hover: Parameters<NonNullable<ILightweightChartProps['onHover']>>[0]) =>
      onHoverRef.current?.(hover),
    [],
  );
  useAnimatedReaction(
    () =>
      active.value
        ? getNativeChartHover(scene, touch.value.x, touch.value.y)
        : null,
    (hover, previous) => {
      if (!hover) {
        if (previous) runOnJS(reportHover)({});
        return;
      }
      if (
        isScrubEnabled &&
        hover.time !== undefined &&
        hover.time !== previous?.time &&
        // A quote refresh can change the selected point without a finger move.
        (!previous || hover.x !== previous.x || hover.y !== previous.y)
      ) {
        runOnJS(triggerSelectionHaptic)();
      }
      if (
        !previous ||
        hover.time !== previous.time ||
        hover.price !== previous.price ||
        hover.secondaryPrice !== previous.secondaryPrice ||
        hover.x !== previous.x ||
        hover.y !== previous.y
      )
        runOnJS(reportHover)(hover);
    },
    [scene, reportHover, isScrubEnabled, triggerSelectionHaptic],
  );
  useEffect(() => () => onHoverRef.current?.({}), []);
  const { excludeStartEdgeWidth } = useContext(HeaderScrollGestureContext);
  const {
    x: plotX,
    y: plotY,
    width: plotWidth,
    height: plotHeight,
  } = scene.plot;
  const isGestureEnabled = Boolean(onHover) || isScrubEnabled;
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(isGestureEnabled)
        .activateAfterLongPress(
          TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION,
        )
        .maxPointers(1)
        .onTouchesDown((event, manager) => {
          'worklet';
          const point = event.changedTouches[0];
          if (
            point &&
            (point.x < Math.max(plotX, excludeStartEdgeWidth) ||
              point.x > plotX + plotWidth ||
              point.y > plotHeight)
          )
            manager.fail();
        })
        .onStart((event) => {
          'worklet';
          active.value = true;
          if (onScrubChange) runOnJS(onScrubChange)(true);
          touch.value = { x: event.x, y: event.y };
        })
        .onUpdate((event) => {
          'worklet';
          touch.value = { x: event.x, y: event.y };
        })
        .onFinalize(() => {
          'worklet';
          if (active.value && onScrubChange) runOnJS(onScrubChange)(false);
          active.value = false;
        }),
    [
      isGestureEnabled,
      onScrubChange,
      plotX,
      plotWidth,
      plotHeight,
      excludeStartEdgeWidth,
      active,
      touch,
    ],
  );
  // The pulse rides the point under the crosshair while scrubbing, and goes
  // back to the tail once the touch ends.
  const pulsePoint = useDerivedValue(() => {
    if (active.value) {
      const hover = getNativeChartHover(scene, touch.value.x, touch.value.y);
      const point = scene.hoverPoints.find((p) => p.time === hover.time);
      if (point) return { x: point.x, y: point.y };
    }
    return scene.lastPoint ?? { x: 0, y: 0 };
  }, [scene]);
  const isRouteFocused = useOptionalNavigationFocus();
  const hasPulsePoint = Boolean(pulseLastPoint && scene.lastPoint);
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (hasPulsePoint && isRouteFocused) {
      pulse.value = withRepeat(withTiming(1, { duration: 1400 }), -1, false);
    }
    return () => {
      cancelAnimation(pulse);
      pulse.value = 0;
    };
  }, [hasPulsePoint, isRouteFocused, pulse]);
  const pulseAnchorStyle = useAnimatedStyle(
    () => ({
      transform: [
        { translateX: pulsePoint.value.x - plotX - PULSE_DOT_RADIUS },
        { translateY: pulsePoint.value.y - plotY - PULSE_DOT_RADIUS },
      ],
    }),
    [plotX, plotY],
  );
  const pulseRingStyle = useAnimatedStyle(() => ({
    opacity: (1 - pulse.value) * 0.5,
    transform: [{ scale: 1 + 1.4 * pulse.value }],
  }));
  const pulseDotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.3 * Math.sin(Math.PI * pulse.value) }],
  }));
  const pulseColor = props.pulseLastPointColor ?? config.theme.lineColor;
  const pulseClipStyle = useMemo(
    () => [
      pulseStyles.clip,
      {
        left: plotX,
        top: plotY,
        width: plotWidth,
        height: plotHeight,
      },
    ],
    [plotHeight, plotWidth, plotX, plotY],
  );
  const pulseCircleColorStyle = useMemo(
    () => [pulseStyles.circle, { backgroundColor: pulseColor }],
    [pulseColor],
  );
  return (
    <Stack
      testID="lightweight-chart-native"
      height={height}
      width="100%"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      <GestureDetector gesture={gesture}>
        <Canvas testID="lightweight-chart-skia" style={{ flex: 1 }}>
          <Picture picture={picture} />
          <Picture picture={crosshair} />
        </Canvas>
      </GestureDetector>
      {/* Animate the live dot as native transform/opacity layers instead of a
          full-chart Skia TextureView so continuous 60/120fps pulses do not
          compete with Android scroll composition. */}
      {hasPulsePoint ? (
        <View pointerEvents="none" style={pulseStyles.overlay}>
          <View
            testID="lightweight-chart-pulse"
            pointerEvents="none"
            style={pulseClipStyle}
          >
            <Animated.View style={[pulseStyles.anchor, pulseAnchorStyle]}>
              <Animated.View style={[pulseCircleColorStyle, pulseRingStyle]} />
              <Animated.View style={[pulseCircleColorStyle, pulseDotStyle]} />
            </Animated.View>
          </View>
        </View>
      ) : null}
    </Stack>
  );
}
