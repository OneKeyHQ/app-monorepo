import BigNumber from 'bignumber.js';

import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';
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

/**
 * Formats a token amount or fiat value as NativeList text, keeping subscript
 * zeros as segments.
 */
export function formatHistoryNumber(
  value: string | undefined,
  options: {
    symbol?: string;
    currency?: string;
    balance?: boolean;
    hideValue?: boolean;
    signs?: boolean;
  },
): { text: string; textSegments?: readonly ValueTextSegment[] } {
  if (options.hideValue) {
    return {
      text:
        options.balance && options.symbol ? `**** ${options.symbol}` : '****',
    };
  }
  if (!value || value === '-') return { text: '-' };
  // Multi-asset summaries contain localized descriptions, not numeric values.
  if (new BigNumber(value).isNaN()) return { text: value };
  return toNativeListText(
    numberFormatAsRenderText(value, {
      formatter: options.balance ? 'balance' : 'value',
      formatterOptions: {
        tokenSymbol: options.symbol,
        currency: options.currency,
        showPlusMinusSigns: options.signs,
      },
    }),
  );
}
