/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import { NativeWebView } from './NativeWebView';

type IWebViewMockProps = { onMessage: (event: object) => void };
let mockWebView: IWebViewMockProps;
const mockInjectJavaScript = jest.fn();

jest.mock('react-native', () => ({
  RefreshControl: () => null,
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: React.forwardRef<object, IWebViewMockProps>((props, ref) => {
      mockWebView = props;
      React.useImperativeHandle(ref, () => ({
        injectJavaScript: mockInjectJavaScript,
        stopLoading: jest.fn(),
      }));
      return null;
    }),
  };
});
jest.mock('@onekeyhq/components', () => ({ Stack: () => null }));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/geckoview', () => () => null);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: true },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('./ErrorView', () => () => null);

// With the real bridge to the wallet. `goBackInTab` relies on this.
it('hands an empty message on to the web tab, and the wallet hears nothing of it', () => {
  const receiveHandler = jest.fn();
  const onMessage = jest.fn();
  const log = (['log', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined),
  );
  render(
    <NativeWebView
      src="https://dapp.example/"
      pullToRefreshEnabled={false}
      receiveHandler={receiveHandler}
      onMessage={onMessage}
    />,
  );
  const send = (data: string) => {
    const event = { nativeEvent: { data, url: 'https://dapp.example/' } };
    act(() => mockWebView.onMessage(event));
    return event;
  };

  const event = send('');
  expect(onMessage.mock.calls).toEqual([[event]]);
  expect(receiveHandler).not.toHaveBeenCalled();
  expect(mockInjectJavaScript).not.toHaveBeenCalled();
  log.forEach((spy) => expect(spy).not.toHaveBeenCalled());

  // The same way does carry a request of the page.
  send('{"id":1,"type":"REQUEST","scope":"ethereum","data":{"method":"a"}}');
  expect(receiveHandler).toHaveBeenCalledTimes(1);
  log.forEach((spy) => spy.mockRestore());
});
