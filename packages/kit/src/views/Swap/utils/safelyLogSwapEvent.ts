export function safelyLogSwapEvent(action: () => void) {
  try {
    action();
  } catch {
    // Telemetry failures must never interrupt a trade or its cleanup.
  }
}
