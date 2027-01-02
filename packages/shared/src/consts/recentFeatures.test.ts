import {
  RECENT_FEATURES_MAX_VISIBLE,
  RECENT_FEATURE_IDS,
  selectVisibleRecentFeatures,
  sortRecentFeatures,
} from './recentFeatures';

import type { IRecentFeatureId, IRecentFeatureRecord } from './recentFeatures';

const always = () => true;
// The first id is the newest.
const toRecords = (ids: readonly IRecentFeatureId[]): IRecentFeatureRecord[] =>
  ids.map((id, index) => ({ id, updatedAt: 1000 - index }));

describe('selectVisibleRecentFeatures', () => {
  it('shows twelve of the whitelist, newest first', () => {
    const visible = selectVisibleRecentFeatures(
      toRecords(RECENT_FEATURE_IDS),
      always,
    );
    expect(RECENT_FEATURES_MAX_VISIBLE).toBe(12);
    expect(visible).toEqual(RECENT_FEATURE_IDS.slice(0, 12));
  });

  it('moves the thirteenth to the front once it is used again', () => {
    const thirteen = RECENT_FEATURE_IDS.slice(0, 13);
    const records = toRecords(thirteen).map((record) =>
      record.id === thirteen[12] ? { ...record, updatedAt: 2000 } : record,
    );
    const visible = selectVisibleRecentFeatures(
      sortRecentFeatures(records),
      always,
    );
    expect(visible).toEqual([thirteen[12], ...thirteen.slice(0, 11)]);
  });

  it('fills the place of unavailable features from older ones', () => {
    const visible = selectVisibleRecentFeatures(
      toRecords(RECENT_FEATURE_IDS),
      (id) => id !== 'history' && id !== 'approvals',
    );
    expect(visible).toHaveLength(12);
    expect(visible).not.toContain('history');
    expect(visible).not.toContain('approvals');
    expect(visible[11]).toBe(RECENT_FEATURE_IDS[13]);
  });

  it('drops ids this version does not know', () => {
    const records = [
      { id: 'retired' as IRecentFeatureId, updatedAt: 3000 },
      ...toRecords(['history']),
    ];
    expect(selectVisibleRecentFeatures(records, always)).toEqual(['history']);
  });
});
