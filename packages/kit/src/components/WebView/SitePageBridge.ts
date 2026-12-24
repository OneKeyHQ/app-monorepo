import { injectedFactory } from '@onekeyfe/cross-inpage-provider-core';
import { JsBridgeNativeHost } from '@onekeyfe/onekey-cross-webview';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

/**
 * Bridge of a web view that shows the pages of sites. Every message is for one
 * site: a reply for the site that asked, an event for the site the last message
 * came from. The page itself compares, so the message always meets the page
 * that is open when it arrives.
 */
export class SitePageBridge extends JsBridgeNativeHost {
  // The payload comes as an object, which has the site of a reply.
  override sendAsString = false;

  override sendPayload(payload: IJsBridgeMessagePayload) {
    const origin = payload.peerOrigin || this.remoteInfo.origin || '';
    // Messages of a page without an origin, such as a sandboxed one, can count
    // under 'null'. Its `location` still has the address it was loaded from.
    const pageOrigin =
      origin === 'null' ? 'window.origin' : 'window.location.origin';
    const receiveCode = injectedFactory.createCodeJsBridgeReceive(
      JSON.stringify(payload),
    );
    this.webviewRef?.current?.injectJavaScript(`
  if (${pageOrigin} === ${JSON.stringify(origin)}) {
    ${receiveCode}
  }
  void 0;
  `);
  }
}
