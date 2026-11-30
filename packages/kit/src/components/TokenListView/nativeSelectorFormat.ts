import { toNativeListText } from '@onekeyhq/kit/src/utils/nativeListText';
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';

import type { ValueTextSegment } from '@onekeyfe/react-native-native-list';

export function formatNativeSelectorAmount(
  value: string,
  formatter: 'balance' | 'value' | 'price' | 'priceChange',
  currency?: string,
  showPlusMinusSigns?: boolean,
): { text: string; segments?: readonly ValueTextSegment[] } {
  if (['--', ' -- ', ' - ', '-'].includes(value)) return { text: value };
  const result = numberFormatAsRenderText(value, {
    formatter,
    formatterOptions: { currency, showPlusMinusSigns },
  });
  const { text, textSegments } = toNativeListText(result);
  return textSegments ? { text, segments: textSegments } : { text };
}
