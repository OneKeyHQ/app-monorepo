export type ISupportErrorContext = {
  title: string;
  // Only the support-safe fields, excluding the toast copy payload.
  diagnosticText: string;
  occurredAt: number;
};

export type ISupportHandoffPhoto = {
  id: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  filename?: string;
};

export type ISupportLogHandoffRequest = {
  ownerUserId: string | null;
  conversationId?: string;
  requestId?: string;
  errorContext?: ISupportErrorContext;
  draft?: string;
  photo?: ISupportHandoffPhoto;
};

export type ISupportLogHandoff = ISupportLogHandoffRequest & {
  expiresAt: number;
};

export const SUPPORT_LOG_HANDOFF_TTL_MS = 2 * 60_000;

export function supportLogHandoffKey(tabId: number) {
  return `onekeySupportLogHandoff:${tabId}`;
}

export function withSupportLogHandoffLock<T>(
  key: string,
  operation: () => Promise<T>,
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(key, operation) : operation();
}
