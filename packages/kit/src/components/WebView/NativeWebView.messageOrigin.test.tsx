/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { NativeWebView } from './NativeWebView';

import type { IInpageProviderWebViewProps } from './types';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';

const mockPlatformEnv: { isNativeIOS: boolean; isNativeAndroid: boolean } = {
  isNativeIOS: true,
  isNativeAndroid: false,
};
let mockNativeProps: WebViewProps | undefined;

jest.mock('react-native', () => ({
  RefreshControl: () => null,
  StyleSheet: { create: <T,>(styles: T) => styles },
}));

jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: React.forwardRef((props: WebViewProps, _ref) => {
      mockNativeProps = props;
      return React.createElement('div');
    }),
  };
});

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Stack: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('div', null, children),
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false, settings: {} }],
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/geckoview', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('./ErrorView', () => ({ __esModule: true, default: () => null }));

const FIRST_PAGE = 'https://first.example/start';
const OWN_PAGE_ON_IOS =
  'file:///private/var/containers/Bundle/Application/app/web-embed/index.html#/webembed_api';

function setup(props: Partial<IInpageProviderWebViewProps & WebViewProps>) {
  const receiveHandler = jest.fn(
    async (_payload: { origin?: string }) => undefined,
  );
  const onMessage = jest.fn();
  render(
    <NativeWebView
      src=""
      pullToRefreshEnabled={false}
      receiveHandler={
        receiveHandler as unknown as IInpageProviderWebViewProps['receiveHandler']
      }
      onMessage={onMessage}
      {...props}
    />,
  );
  return {
    onMessage,
    // Origins the bridge counted the messages under, one per delivered message.
    originsOf: (...addresses: (string | undefined)[]) => {
      act(() => {
        addresses.forEach((url, index) => {
          mockNativeProps?.onMessage?.({
            nativeEvent: {
              url,
              data: JSON.stringify({
                id: index + 1,
                type: 'REQUEST',
                scope: 'ethereum',
                data: { method: 'eth_accounts' },
              }),
            },
          } as WebViewMessageEvent);
        });
      });
      return receiveHandler.mock.calls.map(([payload]) => payload.origin);
    },
  };
}

describe('NativeWebView message origin', () => {
  beforeEach(() => {
    mockNativeProps = undefined;
    // Addresses that are no URL are logged.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('iOS', () => {
    beforeEach(() => {
      mockPlatformEnv.isNativeIOS = true;
      mockPlatformEnv.isNativeAndroid = false;
    });

    it('counts a message under the page that sent it', () => {
      const { originsOf } = setup({ src: FIRST_PAGE });

      expect(
        originsOf(
          'https://first.example/start',
          'https://second.example/path?query=1#hash',
          'http://localhost:3000/',
        ),
      ).toEqual([
        'https://first.example',
        'https://second.example',
        'http://localhost:3000',
      ]);
    });

    it('counts a message of an embedded frame under the address of the frame', () => {
      const { originsOf } = setup({ src: FIRST_PAGE });

      expect(
        originsOf(
          'https://frame.example/embed',
          'blob:https://frame.example/2b0d5a1c-7f43-4c6b-9d1e-0a4f0b7c9e11',
        ),
      ).toEqual(['https://frame.example', 'https://frame.example']);
    });

    it.each([
      ['an empty address', ''],
      ['no address', undefined],
      ['about:blank', 'about:blank'],
      ['about:srcdoc', 'about:srcdoc'],
      ['a data URL', 'data:text/html,hello'],
    ])('delivers no message that comes with %s', (_name, url) => {
      const { originsOf } = setup({ src: FIRST_PAGE });

      expect(originsOf(url)).toEqual([]);
    });

    it("keeps the origin 'null' for the app's own files", () => {
      const { originsOf } = setup({
        source: { uri: 'web-embed/index.html' },
      });

      expect(originsOf(OWN_PAGE_ON_IOS)).toEqual(['null']);
    });

    it('passes every message on to onMessage', () => {
      const { onMessage, originsOf } = setup({ src: FIRST_PAGE });

      originsOf('https://second.example/', '', 'about:blank');

      expect(
        onMessage.mock.calls.map(
          ([event]: [WebViewMessageEvent]) => event.nativeEvent.url,
        ),
      ).toEqual(['https://second.example/', '', 'about:blank']);
    });
  });

  describe('Android', () => {
    beforeEach(() => {
      mockPlatformEnv.isNativeIOS = false;
      mockPlatformEnv.isNativeAndroid = true;
    });

    it('counts a message under its address, or under src without one', () => {
      const { originsOf } = setup({ src: FIRST_PAGE });

      expect(originsOf('https://second.example', '', undefined)).toEqual([
        'https://second.example',
        'https://first.example',
        'https://first.example',
      ]);
    });

    it("delivers no message of a site that comes with 'null'", () => {
      const { onMessage, originsOf } = setup({ src: FIRST_PAGE });

      expect(originsOf('null')).toEqual([]);
      expect(onMessage).toHaveBeenCalledTimes(1);
    });

    it("keeps the origin 'null' for the app's own files", () => {
      const { originsOf } = setup({
        source: { uri: 'file:///android_asset/web-embed/index.html' },
      });

      expect(originsOf('null')).toEqual(['null']);
    });

    it("counts the app's own page under its local address", () => {
      const { originsOf } = setup({
        source: { uri: 'https://web-embed.onekey.localhost/index.html' },
      });

      expect(originsOf('https://web-embed.onekey.localhost')).toEqual([
        'https://web-embed.onekey.localhost',
      ]);
    });
  });
});
