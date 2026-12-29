/** @jest-environment jsdom */
import { act, fireEvent, renderHook } from '@testing-library/react';

import { useOnWebPaste } from '../Input';

import type { TextInputInstance } from 'react-native';

jest.mock('@onekeyfe/react-native-text-input/src/enum', () => ({
  EPasteEventPayloadItemType: { TextPlain: 'text/plain' },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({}));
jest.mock('@onekeyhq/shared/src/errors', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({}));
jest.mock('../../hooks', () => ({}));
jest.mock('../../primitives', () => ({}));
jest.mock('./Input', () => ({}));
jest.mock('./InputAddOnItem', () => ({}));
jest.mock('./sharedStyles', () => ({}));

test.each(['input', 'textarea'])(
  'only cancels handled %s pastes and keeps the existing asynchronous paste callback',
  async (tag) => {
    const node = document.createElement(tag);
    const ref = { current: node as unknown as TextInputInstance };
    const legacy = jest.fn();
    const accept = jest.fn((text: string) => text === 'one\ntwo');
    const { unmount } = renderHook(() => useOnWebPaste(ref, legacy, accept));
    const paste = (text: string) =>
      fireEvent.paste(node, {
        clipboardData: {
          getData: (type: string) => (type === 'text/plain' ? text : ''),
          items: [
            {
              kind: 'string',
              getAsString: (callback: (value: string) => void) =>
                callback(text),
            },
          ],
        },
      });
    expect(paste('one\ntwo')).toBe(false);
    expect(accept).toHaveBeenCalledWith('one\ntwo');
    expect(legacy).not.toHaveBeenCalled();
    await act(async () => {
      expect(paste('ordinary')).toBe(true);
    });
    expect(legacy).toHaveBeenCalledTimes(1);
    unmount();
    expect(paste('one\ntwo')).toBe(true);
  },
);
