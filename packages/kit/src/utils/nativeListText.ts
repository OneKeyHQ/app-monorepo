import type { IFormatDisplayNumberPart } from '@onekeyhq/shared/src/utils/numberUtils';

import type { ValueTextSegment } from '@onekeyfe/react-native-native-list';

export function toNativeListText(
  rendered: string | IFormatDisplayNumberPart[],
  expandSubscript = false,
): { text: string; textSegments?: readonly ValueTextSegment[] } {
  if (typeof rendered === 'string') return { text: rendered };

  const textSegments = rendered.map<ValueTextSegment>((part) =>
    typeof part === 'string'
      ? { text: part }
      : {
          text: String(part.value),
          ...(part.type === 'sub' ? { style: 'subscript' as const } : {}),
        },
  );
  const text = expandSubscript
    ? rendered
        .map((part) => {
          if (typeof part === 'string') return part;
          return part.type === 'sub' ? '0'.repeat(part.value - 1) : '';
        })
        .join('')
    : textSegments.map((part) => part.text).join('');
  return { text, textSegments };
}
