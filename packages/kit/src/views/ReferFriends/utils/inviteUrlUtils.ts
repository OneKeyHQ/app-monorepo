/**
 * Format invite URL for display by removing protocol
 * @param url - Full URL like "https://onekey.so/invite/ABC123"
 * @returns Formatted URL like "onekey.so/invite/ABC123"
 */
export function formatInviteUrlForDisplay(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/**
 * Lets a displayed link wrap after each "/" instead of mid-word: a URL has no
 * break points of its own. Display only; copy the original URL.
 */
export function addUrlLineBreakHints(displayUrl: string): string {
  return displayUrl.replace(/\//g, '/\u200B');
}

/**
 * Splits a displayed invite link before its code, so the code (and any page
 * after it) can stay whole while the domain part truncates. Without the code
 * in the link the whole link is the head.
 */
export function splitInviteUrlAtCode(
  displayUrl: string,
  code: string,
): { head: string; tail: string } {
  const segments = displayUrl.split('/');
  // A whole path segment, never the domain: a code that only prefixes a
  // segment ("a" in "app") is not it.
  const codeIndex = code ? segments.lastIndexOf(code) : -1;
  if (codeIndex < 1) {
    return { head: displayUrl, tail: '' };
  }
  return {
    head: `${segments.slice(0, codeIndex).join('/')}/`,
    tail: segments.slice(codeIndex).join('/'),
  };
}

/**
 * Generate invite URL from template by replacing the code
 * @param template - URL template like "https://onekey.so/invite/OLD_CODE"
 * @param code - New invite code
 * @returns Generated URL like "https://onekey.so/invite/NEW_CODE"
 */
export function generateInviteUrlFromTemplate(
  template: string,
  code: string,
): string {
  const lastSlashIndex = template.lastIndexOf('/');
  return template.substring(0, lastSlashIndex + 1) + code;
}
