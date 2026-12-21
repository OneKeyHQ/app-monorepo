import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Shared animateOnly constants to avoid creating new arrays on every render.
export const ANIMATE_ONLY_OPACITY = ['opacity'] as string[];
export const ANIMATE_ONLY_TRANSFORM = ['transform'] as string[];
export const ANIMATE_ONLY_OPACITY_TRANSFORM = [
  'opacity',
  'transform',
] as string[];
export const ANIMATE_ONLY_WIDTH = ['width'] as string[];
export const ANIMATE_ONLY_HEIGHT = ['height'] as string[];
// The web driver writes these names into the CSS `transition` as they are, and
// CSS only knows the hyphenated ones; the native driver matches style keys.
const BORDER_COLOR = platformEnv.isNative ? 'borderColor' : 'border-color';
const BACKGROUND_COLOR = platformEnv.isNative
  ? 'backgroundColor'
  : 'background-color';
export const ANIMATE_ONLY_BORDER_COLOR = [BORDER_COLOR] as string[];
export const ANIMATE_ONLY_BACKGROUND_COLOR = [BACKGROUND_COLOR] as string[];
export const ANIMATE_ONLY_BG_BORDER_COLOR = [
  BACKGROUND_COLOR,
  BORDER_COLOR,
] as string[];
