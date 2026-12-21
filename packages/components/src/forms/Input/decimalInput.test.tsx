/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { Input } from '.';

import { render } from '@testing-library/react';

import { parseEditedAmount } from '../AutoSizeInput/amountEditor';

jest.mock('@onekeyfe/react-native-text-input/src/enum', () => ({
  EPasteEventPayloadItemType: {},
}));
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  getFontSize: () => 16,
  useThemeName: () => 'light',
  useProps: (props: unknown) => props,
}));
jest.mock('../../hooks', () => ({
  useClipboard: () => ({}),
  useSelectionColor: () => undefined,
}));
jest.mock('../../primitives', () => {
  const Pass = ({ children }: PropsWithChildren) => <>{children}</>;
  return { Group: Object.assign(Pass, { Item: Pass }) };
});
jest.mock('./InputAddOnItem', () => ({ InputAddOnItem: () => null }));
jest.mock('./sharedStyles', () => ({ getSharedInputStyles: () => ({}) }));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'de' }, onLocaleChange: jest.fn() },
}));
let mockChange: (text: string) => void;
jest.mock('./Input', () => ({
  Input: ({ onChangeText }: { onChangeText: typeof mockChange }) => {
    mockChange = onChangeText;
    return null;
  },
}));

it('delivers original separators to amount parsers while preserving the normal decimal keyboard contract', () => {
  const accept = jest.fn();
  const view = render(
    <Input testID="price" keyboardType="decimal-pad" onChangeText={accept} />,
  );
  mockChange('5,125');
  expect(accept).toHaveBeenCalledWith('5.125');
  view.rerender(
    <Input
      testID="amount"
      keyboardType="decimal-pad"
      preserveDecimalSeparators
      onChangeText={accept}
    />,
  );
  for (const raw of ['1.234,56', '1,234.56', '1,234,567', '5,125'])
    mockChange(raw);
  const received = accept.mock.calls.slice(1).map(([text]) => text as string);
  expect(received).toEqual(['1.234,56', '1,234.56', '1,234,567', '5,125']);
  expect(received.map(parseEditedAmount)).toEqual([
    '1234.56',
    '1234.56',
    '1234567',
    '5.125',
  ]);
});
