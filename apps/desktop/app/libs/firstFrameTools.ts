// For what the window's preload paints before the app's code is there.
import { FIRST_FONTS_ID } from '@onekeyhq/components/src/desktop/asked';

// The app may be a newer or an older one than the window's shell, as it updates by itself: what does not fit is left out.
export const isWords = (value: unknown): value is string =>
  typeof value === 'string';
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// The app's colors in both themes, as the app left them, or nothing.
export const readColors = (value: unknown) =>
  isRecord(value) && isRecord(value.light) && isRecord(value.dark)
    ? { light: value.light, dark: value.dark }
    : undefined;

export const themeNow = () => {
  const theme = localStorage.getItem('ONEKEY_THEME_PRELOAD');
  return theme === 'dark' ||
    (theme !== 'light' &&
      globalThis.matchMedia('(prefers-color-scheme: dark)').matches)
    ? 'dark'
    : 'light';
};

export const styleOf = (css: string, id = '') =>
  Object.assign(document.createElement('style'), { id, textContent: css });

// The font stays when the frame goes: it is in already, and the app's own would come in once more.
export const fontsOf = (css: string) => styleOf(css, FIRST_FONTS_ID);

export function onceThereIsABody(paint: () => void) {
  if (document.body) {
    paint();
    return;
  }
  const wait = new MutationObserver(() => {
    if (!document.body) return;
    wait.disconnect();
    paint();
  });
  wait.observe(document, { childList: true, subtree: true });
}
