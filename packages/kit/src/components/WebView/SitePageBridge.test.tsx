/** @jest-environment jsdom */

import { createRef } from 'react';

import { runInNewContext } from 'vm';

import { act, render } from '@testing-library/react';

import { NativeWebView } from './NativeWebView';

import type { IInpageProviderWebViewProps } from './types';
import type { IWebViewWrapperRef } from '@onekeyfe/onekey-cross-webview';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';

const mockPlatformEnv: { isNativeIOS: boolean; isNativeAndroid: boolean } = {
  isNativeIOS: true,
  isNativeAndroid: false,
};
let mockNativeProps: WebViewProps | undefined;
let mockRunInPage: (code: string) => void = () => undefined;

jest.mock('react-native', () => ({
  RefreshControl: ({ children }: { children?: unknown }) => children,
  StyleSheet: { create: <T,>(styles: T) => styles },
}));

jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: React.forwardRef((props: WebViewProps, ref) => {
      mockNativeProps = props;
      React.useImperativeHandle(ref, () => ({
        injectJavaScript: (code: string) => mockRunInPage(code),
        stopLoading: () => undefined,
      }));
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

const FIRST = 'https://first.example';
const SECOND = 'https://second.example';

type IMessage = { id?: number; type: string; data?: unknown; error?: unknown };

const request = (id: number) =>
  JSON.stringify({
    id,
    type: 'REQUEST',
    scope: 'ethereum',
    data: { method: 'eth_accounts' },
  });

function setup(props: Partial<IInpageProviderWebViewProps & WebViewProps>) {
  const ref = createRef<IWebViewWrapperRef>();
  const requests: {
    resolve: (result: unknown) => void;
    reject: (error: Error) => void;
  }[] = [];
  const received: { page: string; text: string }[] = [];

  render(
    <NativeWebView
      ref={ref}
      src=""
      pullToRefreshEnabled={false}
      receiveHandler={
        (() =>
          new Promise((resolve, reject) => {
            requests.push({ resolve, reject });
          })) as unknown as IInpageProviderWebViewProps['receiveHandler']
      }
      {...props}
    />,
  );

  return {
    // Opens a page, which takes messages the way an injected provider does.
    open: (url: string, page: { origin?: string } = {}) => {
      const location = { origin: new URL(url).origin };
      const window = {
        origin: location.origin,
        ...page,
        location,
        $onekey: {
          jsBridge: {
            receive: (text: string) => received.push({ page: url, text }),
          },
        },
      };
      mockRunInPage = (code) => {
        runInNewContext(code, { window });
      };
    },
    // A message comes with the address the web view reports for its sender.
    ask: (address: string, id: number) =>
      act(() => {
        mockNativeProps?.onMessage?.({
          nativeEvent: { url: address, data: request(id) },
        } as WebViewMessageEvent);
      }),
    // The bridge takes a message that counts under this origin.
    askAs: (origin: string, id: number) =>
      act(() => {
        ref.current?.jsBridge?.receive(request(id), { origin });
      }),
    answer: (index: number, result: unknown) =>
      act(async () => requests[index].resolve(result)),
    fail: (index: number, message: string) =>
      act(async () => requests[index].reject(new Error(message))),
    sendEvent: (data: unknown) =>
      ref.current?.jsBridge?.requestSync({ scope: 'ethereum', data }),
    // What the pages took, with the page that took it.
    taken: () =>
      received.map(({ page, text }) => {
        const { id, type, data, error } = JSON.parse(text) as IMessage;
        return { page, type, ...(id ? { id } : {}), data, error };
      }),
  };
}

const accountsChanged = (address: string) => ({
  method: 'metamask_accountsChanged',
  params: [address],
});

describe('SitePageBridge', () => {
  beforeEach(() => {
    mockNativeProps = undefined;
    // The bridge logs the errors it passes on.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe.each([
    ['iOS', { isNativeIOS: true, isNativeAndroid: false }],
    ['Android', { isNativeIOS: false, isNativeAndroid: true }],
  ])('%s', (_name, platform) => {
    beforeEach(() => {
      Object.assign(mockPlatformEnv, platform);
    });

    it('gives a slow reply to the page that asked, also on another path', async () => {
      const web = setup({ src: FIRST });
      web.open(`${FIRST}/start`);
      web.ask(FIRST, 7);
      web.open(`${FIRST}/other/path?query=1#hash`);
      await web.answer(0, ['0x1']);

      expect(web.taken()).toEqual([
        {
          page: `${FIRST}/other/path?query=1#hash`,
          type: 'RESPONSE',
          id: 7,
          data: ['0x1'],
        },
      ]);
    });

    it('gives a reply to no page of another site', async () => {
      const web = setup({ src: FIRST });
      web.open(FIRST);
      web.ask(FIRST, 7);
      web.ask(FIRST, 8);
      web.open(SECOND);
      web.ask(SECOND, 9);
      await web.answer(0, ['0x1']);
      await web.fail(1, 'rejected');
      await web.answer(2, []);

      expect(web.taken()).toEqual([
        { page: SECOND, type: 'RESPONSE', id: 9, data: [] },
      ]);
    });

    it('gives an error to the page that asked', async () => {
      const web = setup({ src: FIRST });
      web.open(FIRST);
      web.ask(FIRST, 7);
      await web.fail(0, 'rejected');

      expect(web.taken()).toEqual([
        {
          page: FIRST,
          type: 'RESPONSE',
          id: 7,
          error: expect.objectContaining({ message: 'rejected' }),
        },
      ]);
    });

    it('gives an event to the site the last message came from', () => {
      const web = setup({ src: FIRST });
      web.open(FIRST);
      web.ask(FIRST, 1);
      web.sendEvent(accountsChanged('0x1'));
      // The next page is open and has not written yet.
      web.open(SECOND);
      web.sendEvent(accountsChanged('0x2'));
      web.ask(SECOND, 1);
      web.sendEvent(accountsChanged('0x3'));
      // Back on the first page, which was kept and does not write again.
      web.open(FIRST);
      web.sendEvent(accountsChanged('0x4'));

      expect(web.taken()).toEqual([
        { page: FIRST, type: 'REQUEST', data: accountsChanged('0x1') },
        { page: SECOND, type: 'REQUEST', data: accountsChanged('0x3') },
      ]);
    });

    it('gives no event to a page before the first message', () => {
      const web = setup({ src: FIRST });
      web.open(FIRST);
      web.sendEvent(accountsChanged('0x1'));

      expect(web.taken()).toEqual([]);
    });

    it('gives a message to a sandboxed page by its address', async () => {
      const web = setup({ src: FIRST });
      web.open(`${FIRST}/sandboxed`, { origin: 'null' });
      web.ask(`${FIRST}/sandboxed`, 7);
      await web.answer(0, ['0x1']);
      web.sendEvent(accountsChanged('0x1'));

      expect(web.taken()).toEqual([
        {
          page: `${FIRST}/sandboxed`,
          type: 'RESPONSE',
          id: 7,
          data: ['0x1'],
        },
        {
          page: `${FIRST}/sandboxed`,
          type: 'REQUEST',
          data: accountsChanged('0x1'),
        },
      ]);
    });

    it.each([
      ['with an address', FIRST, {}],
      [
        "with an address and 'null' as its own origin",
        FIRST,
        { origin: 'null' },
      ],
      ['without an address', 'about:blank', {}],
    ])(
      "gives nothing for the origin 'null' to a page %s",
      async (_page, url, page) => {
        const web = setup({ src: FIRST });
        web.open(url, page);
        web.askAs('null', 7);
        web.askAs('null', 8);
        await web.answer(0, ['0x1']);
        await web.fail(1, 'rejected');
        web.sendEvent(accountsChanged('0x1'));

        expect(web.taken()).toEqual([]);
      },
    );

    it('passes the content of a message on unchanged', async () => {
      const text = 'quotes " \' ` \\ $ </script> \u2028 \n \u00e9';
      const web = setup({ src: FIRST });
      web.open(FIRST);
      web.ask(FIRST, 7);
      await web.answer(0, { text });

      expect(web.taken()).toEqual([
        { page: FIRST, type: 'RESPONSE', id: 7, data: { text } },
      ]);
    });

    it("gives the app's own page every message", async () => {
      const web = setup({ source: { uri: 'web-embed/index.html' } });
      // The address of the page is not compared here.
      web.open('https://own-page.example');
      web.sendEvent({ method: 'before the first message' });
      web.ask('file:///app/web-embed/index.html', 7);
      await web.answer(0, 'pong');

      expect(web.taken()).toEqual([
        {
          page: 'https://own-page.example',
          type: 'REQUEST',
          data: { method: 'before the first message' },
        },
        {
          page: 'https://own-page.example',
          type: 'RESPONSE',
          id: 7,
          data: 'pong',
        },
      ]);
    });
  });
});
