const HARDWARE_BRIDGE_PORT = '21320';

// Any name of this machine reaches the bridge, e.g. `app.localhost`.
export const HARDWARE_BRIDGE_REQUEST_FILTER = [
  `http://*:${HARDWARE_BRIDGE_PORT}/*`,
  `ws://*:${HARDWARE_BRIDGE_PORT}/*`,
];

/** The hosted hardware SDK page, whose requests the bridge takes. */
export const HARDWARE_SDK_PAGE_ORIGIN = 'https://jssdk.onekey.so';

export function isHardwareBridgePortUrl(url: string): boolean {
  try {
    return new URL(url).port === HARDWARE_BRIDGE_PORT;
  } catch {
    return false;
  }
}

/** The addresses the app and the hardware SDK call the bridge at. */
export function isHardwareBridgeUrl(url: string): boolean {
  return (
    url.startsWith(`http://127.0.0.1:${HARDWARE_BRIDGE_PORT}/`) ||
    url.startsWith(`http://localhost:${HARDWARE_BRIDGE_PORT}/`)
  );
}

function getPageOrigin(url: string): string | undefined {
  try {
    const { protocol, origin } = new URL(url);
    // Chromium's name for the origin of a file, `null` in Node.
    return protocol === 'file:' ? 'file://' : origin;
  } catch {
    return undefined;
  }
}

/**
 * Whether the sender of a request may use the hardware bridge: the app's page,
 * the hardware SDK page the app ships, which has the same origin, and the
 * hosted one. Not the sites the app shows in frames, nor an unknown sender.
 *
 * `initiatorOrigin` is the sender's origin as the browser knows it. Unlike the
 * frame of the request it is also there for shared and service workers.
 */
export function isHardwareBridgeClient({
  initiatorOrigin,
  appShellUrl,
}: {
  initiatorOrigin: string | undefined;
  appShellUrl: string;
}): boolean {
  // `null` names every page without an origin, such as a sandboxed one.
  if (!initiatorOrigin || initiatorOrigin === 'null') return false;
  return (
    initiatorOrigin === getPageOrigin(appShellUrl) ||
    initiatorOrigin === HARDWARE_SDK_PAGE_ORIGIN
  );
}
