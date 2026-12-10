import { ChartFullscreenButton } from './ChartFullscreenButton';

import type { ITradingViewNativeFullscreenButtonProps } from './TradingViewNativeFullscreenButton.types';

export function TradingViewNativeFullscreenButton(
  props: ITradingViewNativeFullscreenButtonProps,
) {
  // Web pages with their own toolbar toggle omit the inline button.
  return props.appearance ? <ChartFullscreenButton {...props} /> : null;
}
