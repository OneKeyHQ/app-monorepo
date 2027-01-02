import { KEYLESS_WEB_TAB_URL_PATTERNS } from './keylessWebTabUrlPatternsConstants';
import {
  type IKeylessWebConnectAlertMessage,
  type IKeylessWebOpenSidePanelMessage,
  KEYLESS_WEB_CONNECT_ALERT_MESSAGE_TYPE,
  KEYLESS_WEB_OPEN_SIDE_PANEL_MESSAGE_TYPE,
} from './keylessWebTypes';

// Web runs the UI and background in one JS runtime. Keep the live login
// check here for the duration of the write and send only its ID over RPC.
const loginGuards = new Map<number, () => boolean>();
let nextLoginId = 0;

export async function withKeylessWebLoginGuard<T>(
  isCurrent: () => boolean,
  save: (loginId: number) => Promise<T>,
): Promise<T> {
  nextLoginId += 1;
  const loginId = nextLoginId;
  loginGuards.set(loginId, isCurrent);
  try {
    return await save(loginId);
  } finally {
    loginGuards.delete(loginId);
  }
}

export function isKeylessWebLoginCurrent(loginId: number): boolean {
  return loginGuards.get(loginId)?.() ?? false;
}

export function isKeylessWebConnectAlertMessage(
  payload: unknown,
): payload is IKeylessWebConnectAlertMessage {
  const message = payload as
    | Partial<IKeylessWebConnectAlertMessage>
    | undefined;
  return (
    message?.type === KEYLESS_WEB_CONNECT_ALERT_MESSAGE_TYPE &&
    typeof message.message === 'string'
  );
}

export function isKeylessWebOpenSidePanelMessage(
  payload: unknown,
): payload is IKeylessWebOpenSidePanelMessage {
  const message = payload as
    | Partial<IKeylessWebOpenSidePanelMessage>
    | undefined;
  return message?.type === KEYLESS_WEB_OPEN_SIDE_PANEL_MESSAGE_TYPE;
}

export function isKeylessWebAutoConnectOriginAllowed(
  input: URL | string | undefined,
): boolean {
  if (!input) {
    return false;
  }
  let url: URL | undefined;
  if (typeof input === 'string') {
    try {
      url = new URL(input);
    } catch {
      return false;
    }
  } else {
    url = input;
  }

  return KEYLESS_WEB_TAB_URL_PATTERNS.some((pattern) => {
    try {
      const patternUrl = new URL(pattern.replace(/\/\*$/, '/'));
      return (
        patternUrl.protocol === url.protocol &&
        patternUrl.hostname === url.hostname
      );
    } catch {
      return false;
    }
  });
}
