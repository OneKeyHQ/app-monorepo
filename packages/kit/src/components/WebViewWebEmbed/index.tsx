import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { NativeModules } from 'react-native';

import { SizableText, Stack, View, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src//background/instance/backgroundApiProxy';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { analytics } from '@onekeyhq/shared/src/analytics';
import {
  REVENUECAT_API_KEY_WEB,
  REVENUECAT_API_KEY_WEB_SANDBOX,
} from '@onekeyhq/shared/src/consts/primeConsts';
import {
  ANDROID_WEB_EMBED_DOCUMENT_URL,
  EWebEmbedRoutePath,
  IOS_WEB_EMBED_DOCUMENT_URL,
  WEB_EMBED_ANDROID_LOCAL_ORIGIN,
} from '@onekeyhq/shared/src/consts/webEmbedConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { BundleUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import { captureException } from '@onekeyhq/shared/src/modules3rdParty/sentry';
import { EWebEmbedPostMessageType } from '@onekeyhq/shared/src/modules3rdParty/webEmebd/postMessage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import webEmbedConfig from '@onekeyhq/shared/src/storage/webEmbedConfig';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { IWebEmbedOnekeyAppSettings } from '@onekeyhq/web-embed/utils/webEmbedAppSettings';

import { useLocaleVariant } from '../../hooks/useLocaleVariant';
import { useThemeVariant } from '../../hooks/useThemeVariant';
import { GlobalJotaiReady } from '../GlobalJotaiReady/GlobalJotaiReady';
import WebView from '../WebView';

// @ts-expect-error text-js module imported as string by babel-plugin-inline-import / esbuild
import injectedWebEmbedCode from './injectedWebEmbed.text-js';

import type { JsBridgeBase } from '@onekeyfe/cross-inpage-provider-core';
import type { IJsBridgeReceiveHandler } from '@onekeyfe/cross-inpage-provider-types';
import type { IWebViewWrapperRef } from '@onekeyfe/onekey-cross-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import type { WebViewErrorEvent } from 'react-native-webview/lib/WebViewTypes';

const initTop = '15%';
const DEV_SESSION_ID_PATTERN =
  /^wk-[0-9a-f]{12}-dev-[0-9a-f]{12}-[0-9a-f]{16}$/u;

function getRuntimeBundleUrl() {
  const sourceCodeModule = NativeModules.SourceCode as
    | { getConstants?: () => { scriptURL?: string } }
    | undefined;
  return sourceCodeModule?.getConstants?.().scriptURL || '';
}

function isPackagedRuntimeBundle() {
  const scriptUrl = getRuntimeBundleUrl();
  return platformEnv.isNativeAndroid
    ? /^assets:\/\/(?:index\.android\.bundle|common\.bundle)$/u.test(scriptUrl)
    : /^file:\/\/.*\.app\/(?:common\.bundle|main\.jsbundle)$/u.test(scriptUrl);
}

function getDevSessionWebEmbedUrl() {
  if (process.env.NODE_ENV === 'production' || !platformEnv.isNative) {
    return undefined;
  }
  const scriptUrl = getRuntimeBundleUrl();
  try {
    const metroUrl = new URL(scriptUrl);
    const sessionId = metroUrl.searchParams.get('resolver.devSessionId');
    if (
      !['http:', 'https:'].includes(metroUrl.protocol) ||
      !DEV_SESSION_ID_PATTERN.test(sessionId || '')
    ) {
      return undefined;
    }
    return `${metroUrl.origin}/onekey-dev-session/web-embed/index.html`;
  } catch {
    return undefined;
  }
}

// Mirrors the handlers registered by WebEmbedLocalOrigin (apps/mobile/android).
const ANDROID_LOCAL_BUNDLE_DIR_MARKER = '/onekey-bundle/';

function getAndroidLocalOriginWebEmbedUrl(webEmbedPath: string) {
  const markerIndex = webEmbedPath.indexOf(ANDROID_LOCAL_BUNDLE_DIR_MARKER);
  if (webEmbedPath && markerIndex >= 0) {
    const relativePath = webEmbedPath.slice(
      markerIndex + ANDROID_LOCAL_BUNDLE_DIR_MARKER.length,
    );
    return `${WEB_EMBED_ANDROID_LOCAL_ORIGIN}/bundle/${relativePath}/index.html`;
  }
  if (webEmbedPath) {
    // A hot-update dir outside the mapped root would silently lose the update.
    defaultLogger.app.webembed.webViewOnError({
      code: 0,
      description: 'web-embed hot-update path is outside onekey-bundle',
      url: webEmbedPath,
    });
  }
  return ANDROID_WEB_EMBED_DOCUMENT_URL;
}

// /onboarding/auto_typing
export function WebViewWebEmbed({
  isSingleton,
  mountId,
  mountSequence,
  requestId,
  isCurrentMount,
  onContentProcessTerminate,
  customReceiveHandler,
  hashRoutePath,
  hashRouteQueryParams,
}: {
  isSingleton?: boolean;
  mountId?: string;
  mountSequence?: number;
  requestId?: string;
  isCurrentMount?: (mountId: string) => boolean;
  onContentProcessTerminate?: (mountId: string) => void;
  customReceiveHandler?: IJsBridgeReceiveHandler;
  hashRoutePath?: EWebEmbedRoutePath;
  hashRouteQueryParams?: Record<string, string>;
}) {
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const { instanceId } = settingsPersistAtom;

  const webviewRef = useRef<IWebViewWrapperRef | null>(null);
  const activationPromiseRef = useRef<Promise<boolean> | undefined>(undefined);
  const connectedBridgeRef = useRef<JsBridgeBase | undefined>(undefined);
  const requestIdRef = useRef(requestId);
  requestIdRef.current = requestId;
  const activateMount = useCallback(() => {
    if (!isSingleton || !mountId || !mountSequence) {
      return Promise.resolve(true);
    }
    if (!activationPromiseRef.current) {
      const activation = backgroundApiProxy.serviceDApp
        .activateWebEmbedMount({
          mountId,
          mountSequence,
          requestId: requestIdRef.current,
        })
        .catch((error: unknown) => {
          if (activationPromiseRef.current === activation) {
            activationPromiseRef.current = undefined;
          }
          throw error;
        });
      activationPromiseRef.current = activation;
    }
    return activationPromiseRef.current;
  }, [isSingleton, mountId, mountSequence]);
  useEffect(() => {
    if (!isSingleton || !mountId) {
      return;
    }
    return () => {
      const activation = activationPromiseRef.current;
      if (activation === undefined) {
        return;
      }
      void activation
        .then((active) => {
          if (active) {
            return backgroundApiProxy.serviceDApp.deactivateWebEmbedMount(
              mountId,
            );
          }
          return undefined;
        })
        .catch(() => undefined);
    };
  }, [activateMount, isSingleton, mountId]);
  const handleSingletonReceive = useCallback<IJsBridgeReceiveHandler>(
    async (payload, bridge) => {
      if (
        mountId &&
        payload.scope === '$private' &&
        ['webEmbedApiReady', 'webEmbedApiNotReady'].includes(
          (payload.data as { method?: string } | undefined)?.method || '',
        )
      ) {
        if (
          (payload.data as { method?: string }).method === 'webEmbedApiReady'
        ) {
          const active = await activateMount();
          const jsBridge = webviewRef.current?.jsBridge as
            | JsBridgeBase
            | undefined;
          if (
            active &&
            jsBridge &&
            isCurrentMount?.(mountId) &&
            connectedBridgeRef.current !== jsBridge
          ) {
            backgroundApiProxy.connectWebEmbedBridge(
              jsBridge,
              mountId,
              mountSequence,
            );
            connectedBridgeRef.current = jsBridge;
          }
        }
        payload.data = {
          ...(payload.data as Record<string, unknown>),
          params: [{ mountId }],
        };
      }
      const result: unknown = await customReceiveHandler?.(payload, bridge);
      return result;
    },
    [
      activateMount,
      customReceiveHandler,
      isCurrentMount,
      mountId,
      mountSequence,
    ],
  );
  const onWebViewRef = useCallback(($ref: IWebViewWrapperRef | null) => {
    webviewRef.current = $ref;
  }, []);
  const [top, setTop] = useState(initTop);
  const [minimized, setMinimized] = useState(false);
  const config = useMemo(() => webEmbedConfig.getWebEmbedConfig(), []);
  const themeVariant = useThemeVariant();
  const localeVariant = useLocaleVariant();
  const [devSettingsPersistAtom] = useDevSettingsPersistAtom();

  const [revenuecatApiKey, setRevenuecatApiKey] = useState<string>('');

  useEffect(() => {
    async function getApiKey() {
      try {
        const devSettings =
          await backgroundApiProxy.serviceDevSetting.getDevSetting();
        let apiKey = REVENUECAT_API_KEY_WEB;
        if (devSettings?.settings?.usePrimeSandboxPayment) {
          apiKey = REVENUECAT_API_KEY_WEB_SANDBOX;
        }
        if (!apiKey) {
          defaultLogger.app.webembed.webEmbedRevenuecatApiKey({
            hasKey: false,
            error: 'No REVENUECAT api key found',
          });
          throw new OneKeyLocalError('No REVENUECAT api key found');
        }
        defaultLogger.app.webembed.webEmbedRevenuecatApiKey({ hasKey: true });
        setRevenuecatApiKey(apiKey);
      } catch (error) {
        defaultLogger.app.webembed.webEmbedRevenuecatApiKey({
          hasKey: false,
          error: String(error),
        });
      }
    }
    void getApiKey();
  }, []);

  const webEmbedAppSettings = useMemo<
    IWebEmbedOnekeyAppSettings | undefined
  >(() => {
    defaultLogger.app.webembed.webEmbedAppSettingsResolved({
      hasSettings: true,
      hasTheme: !!themeVariant,
      hasLocale: !!localeVariant,
      hasApiKey: !!revenuecatApiKey,
    });
    if (!themeVariant || !localeVariant || !revenuecatApiKey) {
      return undefined;
    }
    return {
      $settings: settingsPersistAtom,
      $devSettings: devSettingsPersistAtom,
      isDev: platformEnv.isDev ?? false,
      enableTestEndpoint:
        (devSettingsPersistAtom.enabled &&
          devSettingsPersistAtom.settings?.enableTestEndpoint) ??
        false,
      instanceId,
      platform: platformEnv.symbol ?? '',
      appBuildNumber: platformEnv.buildNumber ?? '',
      appVersion: platformEnv.version ?? '',
      themeVariant,
      localeVariant,
      revenuecatApiKey,
    };
  }, [
    themeVariant,
    localeVariant,
    revenuecatApiKey,
    settingsPersistAtom,
    devSettingsPersistAtom,
    instanceId,
  ]);

  const remoteUrl = useMemo(() => {
    if (
      process.env.NODE_ENV !== 'production' ||
      devSettingsPersistAtom.enabled
    ) {
      if (config?.url) {
        return config?.url;
      }
      return getDevSessionWebEmbedUrl();
    }
    return undefined;
  }, [config?.url, devSettingsPersistAtom.enabled]);

  const webEmbedPath = useMemo(() => BundleUpdate.getWebEmbedPath(), []);
  // Keep each platform's existing document URL: switching origins can strand scan databases.
  // Only the bundled singleton opts in; dev, OTA, and checkout keep their own paths.
  const restrictBundledNavigation =
    !!isSingleton &&
    platformEnv.isProduction &&
    platformEnv.isNative &&
    !remoteUrl &&
    !webEmbedPath &&
    isPackagedRuntimeBundle();

  const nativeWebviewSource = useMemo(() => {
    if (remoteUrl) {
      defaultLogger.app.webembed.webEmbedWebViewSource({
        remoteUrl,
      });
      return undefined;
    }
    // Android serves local files from a virtual https origin (file:// is opaque and cannot use OPFS), so storage survives updates.
    if (platformEnv.isNativeAndroid) {
      const nativeUri = getAndroidLocalOriginWebEmbedUrl(webEmbedPath);
      defaultLogger.app.webembed.webEmbedWebViewSource({
        nativeUri,
        restrictBundledNavigation,
      });
      return { uri: nativeUri };
    }
    if (webEmbedPath) {
      return {
        uri: `file://${webEmbedPath}/index.html`,
      };
    }
    // iOS
    if (platformEnv.isNativeIOS) {
      const uri = process.env.ONEKEY_MOBILE_WEB_EMBED_ASSET_LOADER
        ? IOS_WEB_EMBED_DOCUMENT_URL
        : 'web-embed/index.html';
      defaultLogger.app.webembed.webEmbedWebViewSource({
        nativeUri: uri,
        restrictBundledNavigation,
      });
      return { uri };
    }
    defaultLogger.app.webembed.webEmbedWebViewSource({});
    return undefined;
  }, [remoteUrl, restrictBundledNavigation, webEmbedPath]);

  useEffect(() => {
    defaultLogger.app.webembed.webEmbedWebViewUriChanged({
      uri: nativeWebviewSource?.uri,
      remoteUrl,
    });
  }, [nativeWebviewSource?.uri, remoteUrl]);

  // Handle messages from WebView - only works in native environments
  const handleMessage = useCallback((event?: WebViewMessageEvent) => {
    if (event?.nativeEvent.data) {
      let data:
        | {
            type: string;
            data: any;
          }
        | undefined;
      try {
        data = JSON.parse(event.nativeEvent.data);
      } catch (error) {
        console.error(error);
      }
      if (!data) {
        return;
      }
      switch (data.type) {
        case EWebEmbedPostMessageType.TrackEvent:
          {
            const { eventName, eventProps } = data.data as {
              eventName: string;
              eventProps: Record<string, any>;
            };
            analytics.trackEvent(eventName, eventProps);
          }

          break;
        case EWebEmbedPostMessageType.CaptureException: {
          const { error, stackTrace } = data.data as {
            error: string;
            stackTrace: Record<string, string>;
          };
          if (error) {
            const errorObj = new Error(error);
            errorObj.stack = JSON.stringify(stackTrace);
            captureException(errorObj);
          }
          break;
        }
        default:
          break;
      }
    }
  }, []);

  const handleError = useCallback((event: WebViewErrorEvent) => {
    const { code, description, url } = event?.nativeEvent || {};
    defaultLogger.app.webembed.webViewOnError({
      code: code || 0,
      description: description || 'unknown',
      url: url || 'unknown',
    });
  }, []);

  const allowFileAccessByUrl =
    !platformEnv.isNativeAndroid && webEmbedPath ? true : undefined;
  const iosAllowingReadAccessToURL =
    platformEnv.isNativeIOS && webEmbedPath
      ? `file://${webEmbedPath}/`
      : undefined;

  const webview = useMemo(() => {
    if (!webEmbedAppSettings) {
      return null;
    }
    const fullHash = uriUtils.buildUrl({
      path: hashRoutePath,
      query: hashRouteQueryParams,
    });
    console.log('WebViewWebEmbed fullHash', hashRoutePath, fullHash);

    if (
      devSettingsPersistAtom.enabled &&
      devSettingsPersistAtom.settings?.disableWebEmbedApi
    ) {
      return (
        <SizableText>
          WebEmbedApi is disabled, please enable it in dev settings
        </SizableText>
      );
    }

    defaultLogger.app.webembed.renderWebview();

    return (
      <WebView
        oneKeyWebEmbedAssets={restrictBundledNavigation || undefined}
        allowFileAccess={allowFileAccessByUrl}
        allowFileAccessFromFileURLs={allowFileAccessByUrl}
        allowingReadAccessToURL={iosAllowingReadAccessToURL}
        pullToRefreshEnabled={false}
        useGeckoView={false}
        useInjectedNativeCode={false}
        recreateOnContentProcessTerminate={
          isSingleton && mountId && onContentProcessTerminate
            ? () => onContentProcessTerminate(mountId)
            : true
        }
        // *** use remote url
        src={remoteUrl || ''}
        // *** use web-embed local html file
        nativeWebviewSource={nativeWebviewSource}
        onWebViewRef={onWebViewRef}
        customReceiveHandler={
          isSingleton ? handleSingletonReceive : customReceiveHandler
        }
        isWebEmbedChannel={!!isSingleton}
        onMessage={handleMessage}
        onError={handleError}
        nativeInjectedJavaScriptBeforeContentLoaded={`
            ${injectedWebEmbedCode}
            window.location.hash = "${fullHash}";
            const WEB_EMBED_ONEKEY_APP_SETTINGS = ${JSON.stringify(
              webEmbedAppSettings,
            )};
            window.WEB_EMBED_ONEKEY_APP_SETTINGS = WEB_EMBED_ONEKEY_APP_SETTINGS;
            if (typeof window !== 'undefined' && 'wrappedJSObject' in window) {
              try {
                window.wrappedJSObject.WEB_EMBED_ONEKEY_APP_SETTINGS = globalThis.cloneInto(
                  WEB_EMBED_ONEKEY_APP_SETTINGS,
                  window,
                  {
                    cloneFunctions: true
                  }
                );
              } catch (error) {
                console.error('cloneInto error', error);
              }
            }
          `}
      />
    );
  }, [
    webEmbedAppSettings,
    hashRoutePath,
    hashRouteQueryParams,
    devSettingsPersistAtom.enabled,
    devSettingsPersistAtom.settings?.disableWebEmbedApi,
    allowFileAccessByUrl,
    iosAllowingReadAccessToURL,
    remoteUrl,
    nativeWebviewSource,
    restrictBundledNavigation,
    onWebViewRef,
    customReceiveHandler,
    handleSingletonReceive,
    mountId,
    onContentProcessTerminate,
    isSingleton,
    handleMessage,
    handleError,
  ]);

  useEffect(() => {
    const jsBridge = webviewRef?.current?.jsBridge;
    defaultLogger.app.webembed.webEmbedBridgeEffect({
      isNative: !!platformEnv.isNative,
      hasBridge: !!jsBridge,
      hasWebview: !!webview,
      hasSettings: !!webEmbedAppSettings,
      bridgeGlobalOnMessageEnabled: jsBridge?.globalOnMessageEnabled,
    });
    if (!platformEnv.isNative) {
      return;
    }
    if (!jsBridge) {
      return;
    }
    if (!webview) {
      return;
    }
    if (!webEmbedAppSettings) {
      return;
    }
    jsBridge.globalOnMessageEnabled = true;
    // Only the singleton carries webembedApi calls; other instances (Prime modal) use their own handler and must not take over or drop the bridge.
    if (!isSingleton) {
      return;
    }
    if (mountId && mountSequence) {
      let disposed = false;
      void activateMount()
        .then((active) => {
          if (active && !disposed && isCurrentMount?.(mountId)) {
            if (connectedBridgeRef.current !== jsBridge) {
              backgroundApiProxy.connectWebEmbedBridge(
                jsBridge as unknown as JsBridgeBase,
                mountId,
                mountSequence,
              );
              connectedBridgeRef.current = jsBridge as unknown as JsBridgeBase;
            }
          }
        })
        .catch(() => undefined);
      return () => {
        disposed = true;
        connectedBridgeRef.current = undefined;
        backgroundApiProxy.connectWebEmbedBridge(null, mountId, mountSequence);
      };
    }
    backgroundApiProxy.connectWebEmbedBridge(
      jsBridge as unknown as JsBridgeBase,
    );
    return () => {
      // Legacy hosts may still reset readiness when no API mount owns it.
      void backgroundApiProxy.serviceDApp.markWebEmbedApiNotReady();
      backgroundApiProxy.connectWebEmbedBridge(null);
    };
  }, [
    activateMount,
    isCurrentMount,
    isSingleton,
    mountId,
    mountSequence,
    webview,
    webEmbedAppSettings,
  ]);

  const webviewUrlOrUri = useMemo(() => {
    if (remoteUrl) {
      return remoteUrl;
    }
    return nativeWebviewSource?.uri || '';
  }, [nativeWebviewSource?.uri, remoteUrl]);

  const debugViewSize = useMemo(() => {
    if (config?.debug) {
      if (minimized) {
        return { width: '$8', height: '$6', borderWidth: 4, opacity: 1 };
      }
      return { width: '90%', height: '$60', borderWidth: 4, opacity: 1 };
    }
    // Fabric recycles a zero-sized host view during startup layout passes.
    // Keep a tiny transparent surface so the WebView's JS runtime survives
    // those passes while remaining invisible in production.
    return { width: 1, height: 1, borderWidth: 0, opacity: 0 };
  }, [config?.debug, minimized]);

  if (!isSingleton) {
    return webview;
  }

  return (
    <View
      width={debugViewSize.width}
      height={debugViewSize.height}
      minWidth={1}
      minHeight={1}
      borderWidth={debugViewSize.borderWidth}
      opacity={debugViewSize.opacity}
      collapsable={false}
      overflow="hidden"
      top={top}
      left="5%"
      position="absolute"
      backgroundColor="$background"
      borderColor="$border"
    >
      {config?.debug && webviewUrlOrUri ? (
        <Stack>
          <XStack borderBottomWidth={2} borderColor="$border">
            <SizableText
              px="$2"
              size="$bodySm"
              onPress={() => {
                setMinimized((v) => !v);
              }}
            >
              X
            </SizableText>
            <SizableText
              flex={1}
              onPress={() => {
                setTop(top === initTop ? '70%' : initTop);
              }}
              size="$bodySm"
            >
              {webviewUrlOrUri}
            </SizableText>
          </XStack>
        </Stack>
      ) : null}
      {webview}
    </View>
  );
}

function WebViewWebEmbedSingletonView({
  mountId,
  mountSequence,
  requestId,
  isCurrentMount,
  onContentProcessTerminate,
}: {
  mountId?: string;
  mountSequence?: number;
  requestId?: string;
  isCurrentMount?: (mountId: string) => boolean;
  onContentProcessTerminate?: (mountId: string) => void;
}) {
  console.log('WebViewWebEmbedSingletonView render');
  defaultLogger.app.webembed.renderWebviewSingleton();
  return (
    <GlobalJotaiReady>
      <WebViewWebEmbed
        isSingleton
        mountId={mountId}
        mountSequence={mountSequence}
        requestId={requestId}
        isCurrentMount={isCurrentMount}
        onContentProcessTerminate={onContentProcessTerminate}
        hashRoutePath={EWebEmbedRoutePath.webEmbedApi}
      />
    </GlobalJotaiReady>
  );
}

export const WebViewWebEmbedSingleton = memo(WebViewWebEmbedSingletonView);
