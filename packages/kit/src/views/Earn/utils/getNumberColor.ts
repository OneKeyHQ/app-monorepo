import type { ISizableTextProps } from '@onekeyhq/components';

// The given color is a gain's alone: zero, a loss or no number stays plain
export const getNumberColor = (
  value: string | number,
  defaultColor: ISizableTextProps['color'] = '$textSuccess',
): ISizableTextProps['color'] =>
  (typeof value === 'string' ? Number(value) : value) > 0
    ? defaultColor
    : '$text';
