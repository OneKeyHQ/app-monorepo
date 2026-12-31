// The guest preload appends the sender document's origin to each message
// (apps/desktop/rendererPreload/bridgeOrigin.ts). That origin is used for the
// request; a message without it, or whose own `origin` field differs, is
// dropped.
export function getDesktopBridgeMessage(
  args: unknown[] | undefined,
): { data: string; origin: string } | undefined {
  const [data, senderOrigin] = args ?? [];
  if (
    typeof data !== 'string' ||
    typeof senderOrigin !== 'string' ||
    !senderOrigin ||
    senderOrigin === 'null'
  ) {
    return undefined;
  }
  let reportedOrigin: unknown;
  try {
    reportedOrigin = (JSON.parse(data) as { origin?: unknown } | null)?.origin;
  } catch {
    return undefined;
  }
  if (reportedOrigin !== senderOrigin) {
    return undefined;
  }
  return { data, origin: senderOrigin };
}
