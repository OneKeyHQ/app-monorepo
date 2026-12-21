import { memo, useEffect, useMemo, useState } from 'react';

import { View } from 'react-native';
import Animated, {
  Easing,
  Keyframe,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '../../hooks/useStyle';

import {
  createAmountInputCharacters,
  updateAmountInputCharacters,
} from './amountInputTextUtils';

import type { TextStyle } from 'react-native';

// Every text here keeps allowFontScaling off, as the app's SizableText does:
// the amount is sized to its fixed-height box, and a larger system text
// size would clip it

const DURATION = 200;
const TIMING = {
  duration: DURATION,
  easing: Easing.bezier(0.215, 0.61, 0.355, 1),
};

const InputCharacter = memo(function InputCharacter({
  char,
  x,
  entering = false,
  textStyle,
}: {
  char: string;
  x: number;
  entering?: boolean;
  textStyle: TextStyle & { lineHeight: number };
}) {
  const position = useSharedValue(x);
  useEffect(() => {
    position.value = withTiming(x, TIMING);
    return () => cancelAnimation(position);
  }, [position, x]);
  const style = useAnimatedStyle(() => ({ left: position.value }));
  const distance = textStyle.lineHeight;
  const enter = useMemo(
    () =>
      new Keyframe({
        0: { opacity: 0, transform: [{ translateY: distance }] },
        100: {
          opacity: 1,
          transform: [{ translateY: 0 }],
          easing: TIMING.easing,
        },
      }).duration(DURATION),
    [distance],
  );
  const exit = useMemo(
    () =>
      new Keyframe({
        0: { opacity: 1, transform: [{ translateY: 0 }] },
        100: {
          opacity: 0,
          transform: [{ translateY: distance }],
          easing: TIMING.easing,
        },
      }).duration(DURATION),
    [distance],
  );

  const styles = useMemo(
    () => [textStyle, { position: 'absolute' as const, top: 0 }, style],
    [textStyle, style],
  );
  return (
    <Animated.Text
      allowFontScaling={false}
      entering={entering ? enter : undefined}
      exiting={exit}
      style={styles}
    >
      {char}
    </Animated.Text>
  );
});

// Web measures each distinct glyph once in the input's own font. Native
// animates its own text, so no hidden measurement tree is needed here.
export function AnimatedAmountText({
  value,
  fontFamily,
  fontSize,
  availableWidth,
  lineHeight,
  align,
  characterWidths,
  placeholder,
}: {
  value: string;
  fontFamily: string;
  fontSize: number;
  availableWidth: number;
  lineHeight: number;
  align: 'left' | 'center';
  characterWidths: Record<string, number>;
  placeholder: string;
}) {
  const theme = useTheme();
  const displayValue = value || placeholder;
  const [characters, setCharacters] = useState(() =>
    createAmountInputCharacters(displayValue),
  );
  if (characters.text !== displayValue) {
    setCharacters(updateAmountInputCharacters(characters, displayValue));
  }
  const color = value ? theme.text.val : theme.textDisabled.val;
  const textStyle = useMemo(
    () => ({
      fontFamily,
      fontSize,
      lineHeight,
      color,
      fontWeight: '500' as const,
      includeFontPadding: false,
    }),
    [fontFamily, fontSize, lineHeight, color],
  );
  const frame = useMemo(
    () => ({
      width: '100%' as const,
      height: lineHeight,
      overflow: 'hidden' as const,
    }),
    [lineHeight],
  );
  const width = characters.characters.reduce(
    (sum, { char }) => sum + (characterWidths[char] ?? 0),
    0,
  );
  let x = align === 'left' ? 0 : Math.max(0, (availableWidth - width) / 2);
  return (
    <View pointerEvents="none" style={frame}>
      {characters.characters.map((character) => {
        const offset = x;
        x += characterWidths[character.char] ?? 0;
        return (
          <InputCharacter
            key={character.id}
            char={character.char}
            x={offset}
            entering={character.entering}
            textStyle={textStyle}
          />
        );
      })}
    </View>
  );
}
