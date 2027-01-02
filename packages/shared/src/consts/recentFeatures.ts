/**
 * Features the Recent page can show. What the bottom tabs or the sidebar always
 * show (Swap, Perps, Market, Discover, DeFi) and settings that guard the wallet
 * are left out.
 */
export const RECENT_FEATURE_IDS = [
  'history',
  'bookmarks',
  'approvals',
  'risk',
  'bulkCopy',
  'bulkSend',
  'scan',
  'notif',
  'device',
  'prime',
  'referral',
  'subsidy',
  'redeem',
  'support',
  'network',
  'prefs',
  'addressBook',
  'customRpc',
  'addNetwork',
  'exportNet',
  'dapp',
  'signRec',
  'txPrefs',
  'derive',
] as const;

export type IRecentFeatureId = (typeof RECENT_FEATURE_IDS)[number];

export type IRecentFeatureRecord = {
  id: IRecentFeatureId;
  updatedAt: number;
};

/** Three rows of four. */
export const RECENT_FEATURES_MAX_VISIBLE = 12;

const RECENT_FEATURE_ID_SET = new Set<string>(RECENT_FEATURE_IDS);

export function isRecentFeatureId(id: string): id is IRecentFeatureId {
  return RECENT_FEATURE_ID_SET.has(id);
}

export function sortRecentFeatures(
  records: IRecentFeatureRecord[],
): IRecentFeatureRecord[] {
  return records.toSorted((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * The features the page shows, from the stored records, newest first.
 * Unavailable ones are dropped before the cut, so older ones take their place.
 */
export function selectVisibleRecentFeatures(
  records: IRecentFeatureRecord[],
  isAvailable: (id: IRecentFeatureId) => boolean,
): IRecentFeatureId[] {
  const ids = records
    .map(({ id }) => id)
    // An older or newer app version may have stored other ids.
    .filter((id) => isRecentFeatureId(id) && isAvailable(id));
  return ids.slice(0, RECENT_FEATURES_MAX_VISIBLE);
}
