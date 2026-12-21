export const SEARCH_ITEM_ID = 'SEARCH_ITEM_ID';
export const GOOGLE_LOGO_URL =
  'https://uni.onekey-asset.com/static/logo/google.png';

export function isGoogleSearchItem(dappId: string) {
  return dappId === SEARCH_ITEM_ID;
}

/**
 * Only a listed dApp has an ID of its own, and only its name is known to be
 * public. Search also returns rows for the typed text itself, a web search or
 * the typed address, and those are titled with that text.
 */
export function isListedDapp({
  dappId,
  isExactUrl,
}: {
  dappId?: string;
  isExactUrl?: boolean;
}) {
  return Boolean(dappId && !isGoogleSearchItem(dappId) && !isExactUrl);
}
