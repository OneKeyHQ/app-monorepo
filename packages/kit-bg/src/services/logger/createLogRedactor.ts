import {
  LOG_ENTRY_END,
  redactSensitiveLogText,
} from '@onekeyhq/shared/src/logger/utils/redactSensitiveLogText';

/**
 * Redacts UTF-8 log text page by page. The unfinished entry at the end of a
 * page waits for the next one, so a secret split across pages is still matched.
 */
export function createLogRedactor() {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = '';
  return {
    push(page: Uint8Array) {
      pending += decoder.decode(page, { stream: true });
      const lastEnd = pending.lastIndexOf(LOG_ENTRY_END);
      const cut = lastEnd < 0 ? 0 : lastEnd + LOG_ENTRY_END.length;
      const complete = pending.slice(0, cut);
      pending = pending.slice(cut);
      return encoder.encode(redactSensitiveLogText(complete));
    },
    finish() {
      return encoder.encode(redactSensitiveLogText(pending + decoder.decode()));
    },
  };
}
