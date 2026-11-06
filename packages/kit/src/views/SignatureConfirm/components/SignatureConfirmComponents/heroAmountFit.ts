import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { ITokenProps } from '@onekeyhq/kit/src/components/Token';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { FontSizeTokens } from 'tamagui';

// The new page's amounts step down together until each fits on one line: one amount 40, 32, 28; several 28, 24, 20. Past
// the last step the symbol takes its own line, so a number is never cut. History's amount takes the single steps (S8.1).
export const HERO_AMOUNT_STEPS: Record<
  'single' | 'several',
  {
    size: FontSizeTokens;
    lineHeight: number;
    tokenSize: NonNullable<ITokenProps['size']>;
  }[]
> = {
  single: [
    { size: '$heading5xl', lineHeight: 48, tokenSize: 'xl' },
    { size: '$heading4xl', lineHeight: 40, tokenSize: 'lg' },
    { size: '$heading3xl', lineHeight: 36, tokenSize: 'lg' },
  ],
  several: [
    { size: '$heading3xl', lineHeight: 36, tokenSize: 'lg' },
    { size: '$heading2xl', lineHeight: 32, tokenSize: 'lg' },
    { size: '$headingXl', lineHeight: 28, tokenSize: 'lg' },
  ],
};
export const HERO_AMOUNT_LAST_STEP = 2;

// Reads the amount's height inside a layout effect, so it is fitted before its first frame is shown: the web reads the
// element, and the new architecture's measure answers at once.
export function readHeroAmountHeight(
  node: TamaguiElement | null,
  onHeight: (height: number) => void,
) {
  if (!node) {
    return;
  }
  if (platformEnv.isNative) {
    node.measure((_x, _y, _width, height) => onHeight(height));
    return;
  }
  onHeight((node as HTMLElement).offsetHeight);
}
