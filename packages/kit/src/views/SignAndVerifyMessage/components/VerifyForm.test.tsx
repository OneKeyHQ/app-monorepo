/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';

import { formatSignedMessage } from '../signedMessage';

import { VerifyForm } from './VerifyForm';

import type { IVerifyFormData } from './VerifyForm';
import type { UseFormReturn } from 'react-hook-form';

const mockDismiss = jest.fn<void, []>();
let mockNative = false;
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return mockNative;
    },
  },
}));
jest.mock('react-native', () => ({
  Keyboard: { dismiss: () => mockDismiss() },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('@onekeyhq/shared/src/config/networkIds', () => ({
  getNetworkIdsMap: () => ({ btc: 'btc', eth: 'eth', sol: 'sol' }),
}));
jest.mock('@onekeyhq/shared/src/utils/btcUtils', () => ({
  isTaprootAddress: (value: string) => value.startsWith('bc1p'),
}));
jest.mock('@onekeyhq/shared/src/utils/hexUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { isBTCNetwork: (id: string) => id === 'btc' },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceValidator: {
      localValidateAddress: async ({
        address,
        networkId,
      }: {
        address: string;
        networkId: string;
      }) => ({
        isValid: networkId === (address.startsWith('bc1') ? 'btc' : 'eth'),
      }),
    },
  },
}));
jest.mock('@onekeyhq/components', () => {
  const pass = ({ children }: { children: ReactNode }) => <>{children}</>;
  const input = ({
    testID,
    onPasteText,
    onChangeText,
    onSelectionChange,
  }: {
    testID: string;
    onPasteText?: (text: string) => boolean;
    onChangeText?: (text: string) => string;
    onSelectionChange?: (event: {
      nativeEvent: { selection: { start: number; end: number } };
    }) => void;
  }) => (
    <textarea
      data-testid={testID}
      onSelect={({ currentTarget }) =>
        onSelectionChange?.({
          nativeEvent: {
            selection: {
              start: currentTarget.selectionStart,
              end: currentTarget.selectionEnd,
            },
          },
        })
      }
      onPaste={(event) => {
        if (onPasteText?.(event.clipboardData.getData('text/plain')))
          event.preventDefault();
      }}
      onChange={(event) => onChangeText?.(event.target.value)}
    />
  );
  return {
    Form: Object.assign(pass, { Field: pass }),
    Input: input,
    TextAreaInput: input,
    Radio: () => null,
    Switch: () => null,
  };
});

let form: UseFormReturn<IVerifyFormData>;
function Harness() {
  form = useForm<IVerifyFormData>({
    defaultValues: {
      message: 'old',
      address: 'old',
      signature: 'old',
      hexFormat: true,
      format: '',
    },
  });
  return <VerifyForm form={form} />;
}
const fields = {
  message: ' one\n\ntwo ',
  address: 'bc1q-example',
  signature: Buffer.alloc(105, 2).toString('base64'),
};
const block = formatSignedMessage({ ...fields, network: 'ETHEREUM' });
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => {
  jest.useRealTimers();
});
test('native edits inside a prefixed block keep other fields and the keyboard', () => {
  mockNative = true;
  render(<Harness />);
  const input = screen.getByTestId('sign-verify-verify-message-input');
  const previous = `Note: ${block}`;
  act(() => form.setValue('message', previous));
  fireEvent.change(input, { target: { value: previous.replace('one', 'on') } });
  expect(form.getValues('address')).toBe('old');
  expect(form.getValues('signature')).toBe('old');
  expect(mockDismiss).not.toHaveBeenCalled();
});
test('native selection replacement can share both delimiters with the old text', () => {
  mockNative = true;
  render(<Harness />);
  const input = screen.getByTestId<HTMLTextAreaElement>(
    'sign-verify-verify-message-input',
  );
  const previous = formatSignedMessage({
    ...fields,
    message: 'longer previous message',
    network: 'ETHEREUM',
  });
  act(() => form.setValue('message', previous));
  input.value = previous;
  input.focus();
  input.setSelectionRange(0, previous.length);
  fireEvent.select(input);
  fireEvent.change(input, { target: { value: block } });
  expect(form.getValues('message')).toBe(fields.message);
  expect(form.getValues('address')).toBe(fields.address);
  expect(mockDismiss).toHaveBeenCalledTimes(1);
});
describe.each([true, false])('native=%s', (native) => {
  test.each(['message', 'address', 'signature'])(
    'fills from %s and infers from the detected address',
    async (field) => {
      mockNative = native;
      render(<Harness />);
      const input = screen.getByTestId(`sign-verify-verify-${field}-input`);
      if (native) {
        fireEvent.change(input, { target: { value: `o${block}d` } });
        expect(mockDismiss).toHaveBeenCalledTimes(1);
      } else {
        const paste = (text: string) =>
          fireEvent.paste(input, { clipboardData: { getData: () => text } });
        expect(paste('ordinary')).toBe(true);
        expect(form.getValues('address')).toBe('old');
        expect(paste(block)).toBe(false);
        expect(mockDismiss).not.toHaveBeenCalled();
      }
      await act(async () => jest.advanceTimersByTimeAsync(550));
      expect(form.getValues()).toEqual({
        ...fields,
        hexFormat: true,
        format: 'bip322',
      });
      act(() => form.setValue('format', 'bip137'));
      act(() => form.setValue('message', 'another message'));
      expect(form.getValues('format')).toBe('bip137');
      act(() =>
        form.setValue('signature', Buffer.alloc(65, 31).toString('base64')),
      );
      expect(form.getValues('format')).toBe('bip137');
      act(() => form.setValue('address', 'bc1p-example'));
      await act(async () => jest.advanceTimersByTimeAsync(550));
      expect(form.getValues('format')).toBe('bip322');
      act(() => form.setValue('address', '0x-example'));
      await act(async () => jest.advanceTimersByTimeAsync(550));
      expect(form.getValues('format')).toBe('');
    },
  );
});
