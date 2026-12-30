/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { animations } from '../../tamagui.animations.web';

import {
  ANIMATE_ONLY_BACKGROUND_COLOR,
  ANIMATE_ONLY_BG_BORDER_COLOR,
  ANIMATE_ONLY_BORDER_COLOR,
} from './animationConstants';

type IAnimationInput = Parameters<typeof animations.useAnimations>[0];

// The styles that change color on an element which the web driver only gives
// the transition for `animateOnly`. A name that CSS does not know sets nothing.
const getEasedColors = (animateOnly: string[]) => {
  const { result } = renderHook(() =>
    animations.useAnimations({
      props: { transition: 'quick', animateOnly },
      style: {},
      componentState: {},
      stateRef: { current: {} },
    } as unknown as IAnimationInput),
  );
  const { transition } = result.current?.style as { transition: string };
  const { style } = document.createElement('div');
  for (const [, name] of transition.matchAll(/(?:^|, )([\w-]+) 150ms /g)) {
    style.setProperty(name, 'red');
  }
  return {
    background: style.backgroundColor,
    border: style.borderTopColor,
    text: style.color,
  };
};

test.each([
  [ANIMATE_ONLY_BACKGROUND_COLOR, { background: 'red', border: '', text: '' }],
  [ANIMATE_ONLY_BORDER_COLOR, { background: '', border: 'red', text: '' }],
  [
    ANIMATE_ONLY_BG_BORDER_COLOR,
    { background: 'red', border: 'red', text: '' },
  ],
])('the web driver eases the colors that %j names', (animateOnly, eased) => {
  expect(getEasedColors(animateOnly)).toEqual(eased);
});
