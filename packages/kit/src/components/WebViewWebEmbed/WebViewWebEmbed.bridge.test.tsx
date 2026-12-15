/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { WebViewWebEmbed } from '@onekeyhq/kit/src/components/WebViewWebEmbed';
import {
  ANDROID_WEB_EMBED_DOCUMENT_URL,
  EWebEmbedRoutePath,
  WEB_EMBED_ANDROID_LOCAL_ORIGIN,
} from '@onekeyhq/shared/src/consts/webEmbedConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { IJsBridgeReceiveHandler } from '@onekeyfe/cross-inpage-provider-types';

const mockConnectWebEmbedBridge = jest.fn((_bridge: unknown) => undefined);
const mockMarkWebEmbedApiNotReady = jest.fn(async () => undefined);
const mockJsBridge = { globalOnMessageEnabled: false };
let mockBundlePath = '';
let mockScriptURL: string | undefined;
let mockWebViewProps: Record<string, unknown> | undefined;

jest.mock('react-native', () => ({
  NativeModules: {
    SourceCode: { getConstants: () => ({ scriptURL: mockScriptURL }) },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
    isNativeAndroid: false,
    isDev: false,
    isProduction: false,
  },
}));
jest.mock('@onekeyhq/kit/src//background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    connectWebEmbedBridge: (bridge: unknown) =>
      mockConnectWebEmbedBridge(bridge),
    serviceDApp: {
      markWebEmbedApiNotReady: () => mockMarkWebEmbedApiNotReady(),
    },
    serviceDevSetting: {
      getDevSetting: async () => ({ settings: {} }),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false, settings: {} }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({
  useSettingsPersistAtom: () => [{ instanceId: 'instance' }],
}));
jest.mock('@onekeyhq/shared/src/consts/primeConsts', () => ({
  REVENUECAT_API_KEY_WEB: 'rc-web-key',
  REVENUECAT_API_KEY_WEB_SANDBOX: 'rc-sandbox-key',
}));
jest.mock('@onekeyhq/shared/src/storage/webEmbedConfig', () => ({
  __esModule: true,
  default: { getWebEmbedConfig: () => undefined },
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => ({
  BundleUpdate: { getWebEmbedPath: () => mockBundlePath },
}));
jest.mock('@onekeyhq/shared/src/analytics', () => ({
  analytics: { trackEvent: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/sentry', () => ({
  captureException: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { webembed: new Proxy({}, { get: () => () => undefined }) },
  },
}));
jest.mock('@onekeyhq/components', () => ({
  SizableText: () => null,
  Stack: () => null,
  View: ({ children }: { children?: unknown }) => children ?? null,
  XStack: () => null,
}));
jest.mock('../../hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
jest.mock('../../hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('../GlobalJotaiReady/GlobalJotaiReady', () => ({
  GlobalJotaiReady: ({ children }: { children?: unknown }) => children,
}));
jest.mock('./injectedWebEmbed.text-js', () => '', { virtual: true });
jest.mock('../WebView', () => ({
  __esModule: true,
  default: (
    props: Record<string, unknown> & {
      onWebViewRef: (ref: unknown) => void;
    },
  ) => {
    mockWebViewProps = props;
    props.onWebViewRef({ jsBridge: mockJsBridge });
    return null;
  },
}));

async function mount(props: Parameters<typeof WebViewWebEmbed>[0]) {
  const view = render(<WebViewWebEmbed {...props} />);
  await act(async () => {
    await Promise.resolve();
  });
  view.rerender(<WebViewWebEmbed {...props} />);
  return view;
}

beforeEach(() => {
  mockConnectWebEmbedBridge.mockClear();
  mockMarkWebEmbedApiNotReady.mockClear();
  mockJsBridge.globalOnMessageEnabled = false;
  mockWebViewProps = undefined;
  mockBundlePath = '';
  mockScriptURL = undefined;
  platformEnv.isProduction = false;
  platformEnv.isNativeIOS = true;
  platformEnv.isNativeAndroid = false;
});

describe('WebViewWebEmbed bridge ownership', () => {
  it('Prime purchase modal: keeps its handler and never touches the webEmbed bridge', async () => {
    const customReceiveHandler: IJsBridgeReceiveHandler = jest.fn();
    const view = await mount({
      hashRoutePath: '/prime/purchase' as never,
      hashRouteQueryParams: { primeUserId: 'user' },
      customReceiveHandler,
    });
    expect(mockWebViewProps?.customReceiveHandler).toBe(customReceiveHandler);
    expect(mockWebViewProps?.isWebEmbedChannel).toBe(false);
    expect(mockJsBridge.globalOnMessageEnabled).toBe(true);
    expect(mockConnectWebEmbedBridge).not.toHaveBeenCalled();

    // Closing the modal must not drop the singleton's bridge.
    view.unmount();
    expect(mockConnectWebEmbedBridge).not.toHaveBeenCalled();
    expect(mockMarkWebEmbedApiNotReady).not.toHaveBeenCalled();
  });

  it('singleton: owns the webEmbed bridge and its channel mark', async () => {
    const view = await mount({
      isSingleton: true,
      hashRoutePath: '/webembed/api' as never,
    });
    expect(mockWebViewProps?.isWebEmbedChannel).toBe(true);
    expect(mockConnectWebEmbedBridge).toHaveBeenCalledWith(mockJsBridge);

    view.unmount();
    expect(mockMarkWebEmbedApiNotReady).toHaveBeenCalled();
    expect(mockConnectWebEmbedBridge).toHaveBeenLastCalledWith(null);
  });
});

describe('packaged WebEmbed activation', () => {
  it.each([
    ['iOS', true, true, '', true, 'web-embed/index.html'],
    ['Android', false, true, '', true, ANDROID_WEB_EMBED_DOCUMENT_URL],
    ['iOS dev', true, false, '', true, 'web-embed/index.html'],
    ['Android dev', false, false, '', true, ANDROID_WEB_EMBED_DOCUMENT_URL],
    [
      'iOS OTA',
      true,
      true,
      '/update/web-embed',
      true,
      'file:///update/web-embed/index.html',
    ],
    [
      'Android OTA',
      false,
      true,
      '/onekey-bundle/update/web-embed',
      true,
      `${WEB_EMBED_ANDROID_LOCAL_ORIGIN}/bundle/update/web-embed/index.html`,
    ],
    ['Prime checkout', true, true, '', false, 'web-embed/index.html'],
  ])(
    '%s selects the expected native loader',
    async (_name, ios, production, path, isSingleton, uri) => {
      platformEnv.isNativeIOS = ios;
      platformEnv.isNativeAndroid = !ios;
      platformEnv.isProduction = production;
      mockBundlePath = path;
      mockScriptURL = ios
        ? 'file:///Bundle/Application/OneKey.app/common.bundle'
        : 'assets://index.android.bundle';
      const view = await mount({
        isSingleton,
        hashRoutePath: isSingleton
          ? EWebEmbedRoutePath.webEmbedApi
          : EWebEmbedRoutePath.primePurchase,
      });
      expect(mockWebViewProps?.nativeWebviewSource).toEqual({ uri });
      expect(mockWebViewProps?.oneKeyWebEmbedAssets).toBe(
        production && !path && isSingleton ? true : undefined,
      );
      view.unmount();
    },
  );

  it('does not enable the native loader from OTA JS without verified OTA web assets', async () => {
    platformEnv.isProduction = true;
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = true;
    mockScriptURL =
      'file:///data/user/0/so.onekey/onekey-bundle/update/common.bundle';
    const view = await mount({
      isSingleton: true,
      hashRoutePath: EWebEmbedRoutePath.webEmbedApi,
    });
    expect(mockWebViewProps?.nativeWebviewSource).toEqual({
      uri: ANDROID_WEB_EMBED_DOCUMENT_URL,
    });
    expect(mockWebViewProps?.oneKeyWebEmbedAssets).toBeUndefined();
    view.unmount();
  });
});
