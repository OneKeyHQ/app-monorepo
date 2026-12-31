import { appDebugLogger } from '@onekeyfe/cross-inpage-provider-core';
import { JsBridgeDesktopHost } from '@onekeyfe/onekey-cross-webview';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

const HOST_TO_PAGE_CHANNEL = 'JsBridgeDesktopHostToInjected';

type ISiteWebview = {
  send: (channel: string, data: string, targetOrigin: string) => Promise<void>;
};

/**
 * Every message is for one site: a reply for the site that asked, an event for
 * the site the last message came from. The site is passed after the data, and
 * the guest preload (apps/desktop/rendererPreload/bridgeOrigin.ts) delivers the
 * message only while that site is open.
 */
export class DesktopSitePageBridge extends JsBridgeDesktopHost {
  // The payload comes as an object, which has the site of a reply.
  override sendAsString = false;

  override sendPayload(payload: IJsBridgeMessagePayload | string) {
    if (typeof payload === 'string') return;
    const origin = payload.peerOrigin || this.remoteInfo.origin;
    // 'null' is no site.
    if (!origin || origin === 'null') return;
    const webview: ISiteWebview | null | undefined = this.webviewRef?.current;
    if (!webview) return;
    try {
      webview
        .send(HOST_TO_PAGE_CHANNEL, JSON.stringify(payload), origin)
        .catch((error: unknown) => appDebugLogger.webview('send', error));
    } catch (error) {
      appDebugLogger.webview('send', error);
    }
  }
}
