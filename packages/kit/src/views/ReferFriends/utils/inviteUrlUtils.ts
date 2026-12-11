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
