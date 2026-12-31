/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  ProviderJotaiContextSwap,
  swapToAnotherAccountAddressAtom,
  useSwapIncognitoModeSetting,
} from './atoms';

const mockSettings = {
  swapIncognitoMode: true,
  swapEnableRecipientAddress: false,
  swapToAnotherAccountSwitchOn: false,
};
type ISettings = typeof mockSettings;
const mockWrites: ISettings[] = [];
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  // Native main sees the same snapshot until bg echoes the settings back.
  useSettingsAtom: () => [
    mockSettings,
    (update: (prev: ISettings) => ISettings) =>
      mockWrites.push(update(mockSettings)),
  ],
}));

const recipient = {
  address: 'test-recipient',
  networkId: 'evm--1',
  accountInfo: undefined,
};

function renderSetting(store: ReturnType<typeof createStore>) {
  return renderHook(useSwapIncognitoModeSetting, {
    wrapper: ({ children }: PropsWithChildren) => (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    ),
  }).result;
}

beforeEach(() => {
  mockWrites.length = 0;
  mockSettings.swapEnableRecipientAddress = false;
  mockSettings.swapToAnotherAccountSwitchOn = false;
});

it.each([false, true])(
  'keeps privacy off with one settings write (selected recipient: %s)',
  (selected) => {
    const store = createStore();
    mockSettings.swapToAnotherAccountSwitchOn = selected;
    if (selected) store.set(swapToAnotherAccountAddressAtom(), recipient);
    const result = renderSetting(store);
    act(() => result.current.setSwapIncognitoMode(false));
    expect(mockWrites).toEqual([
      {
        ...mockSettings,
        swapIncognitoMode: false,
        swapToAnotherAccountSwitchOn: false,
      },
    ]);
    expect(store.get(swapToAnotherAccountAddressAtom())).toStrictEqual({
      address: undefined,
      networkId: undefined,
      accountInfo: undefined,
    });
  },
);

it('preserves the selected recipient when custom recipients are enabled', () => {
  const store = createStore();
  mockSettings.swapEnableRecipientAddress = true;
  mockSettings.swapToAnotherAccountSwitchOn = true;
  store.set(swapToAnotherAccountAddressAtom(), recipient);
  const result = renderSetting(store);
  act(() => result.current.setSwapIncognitoMode(false));
  expect(mockWrites).toEqual([{ ...mockSettings, swapIncognitoMode: false }]);
  expect(store.get(swapToAnotherAccountAddressAtom())).toBe(recipient);
});

it('resets only the funding recipient when funding owns the switch', () => {
  const store = createStore();
  mockSettings.swapToAnotherAccountSwitchOn = true;
  store.set(swapToAnotherAccountAddressAtom(), {
    ...recipient,
    enabled: true,
    showCustomRecipient: false,
  });
  const result = renderSetting(store);
  act(() => result.current.setSwapIncognitoMode(false));
  expect(mockWrites).toEqual([{ ...mockSettings, swapIncognitoMode: false }]);
  expect(store.get(swapToAnotherAccountAddressAtom())).toMatchObject({
    enabled: false,
    address: undefined,
    networkId: undefined,
  });
});

it('does not turn off the recipient of another extension window', () => {
  const previous = platformEnv.isExtensionUi;
  platformEnv.isExtensionUi = true;
  try {
    const store = createStore();
    mockSettings.swapToAnotherAccountSwitchOn = true;
    store.set(swapToAnotherAccountAddressAtom(), recipient);
    const result = renderSetting(store);
    act(() => result.current.setSwapIncognitoMode(false));
    expect(mockWrites).toEqual([{ ...mockSettings, swapIncognitoMode: false }]);
    expect(store.get(swapToAnotherAccountAddressAtom())).toMatchObject({
      selectionId: null,
      address: undefined,
      networkId: undefined,
    });
  } finally {
    platformEnv.isExtensionUi = previous;
  }
});
