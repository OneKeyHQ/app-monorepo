import 'fake-indexeddb/auto';

import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import {
  clearAllMapStoresForAppReset,
  createMapStore,
} from '../../dbs/simple/mapStore/createMapStore';

import {
  clearRecentFeatures,
  getRecentFeatures,
  recordRecentFeature,
} from './recentFeatures';

const readIds = async () => (await getRecentFeatures()).map(({ id }) => id);

describe('recent features storage', () => {
  let now = 1000;

  beforeEach(async () => {
    now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    await clearRecentFeatures();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns what was used, newest first, each feature once', async () => {
    for (const id of ['notif', 'device', 'notif', 'scan'] as const) {
      now += 10;
      await recordRecentFeature({ id });
    }
    expect(await readIds()).toEqual(['scan', 'notif', 'device']);
  });

  it('keeps the order within one millisecond and after the clock went back', async () => {
    await recordRecentFeature({ id: 'notif' });
    await recordRecentFeature({ id: 'device' });
    now = 1;
    await recordRecentFeature({ id: 'scan' });
    expect(await readIds()).toEqual(['scan', 'device', 'notif']);
  });

  it('keeps every record when several arrive at once', async () => {
    await Promise.all(
      RECENT_FEATURE_IDS.map((id) => recordRecentFeature({ id })),
    );
    expect(await readIds()).toEqual(RECENT_FEATURE_IDS.toReversed());
  });

  it('stores the id and the time only', async () => {
    await recordRecentFeature({ id: 'notif' });
    const raw = createMapStore<unknown>({ namespace: 'recent-features' });
    expect(await raw.entries()).toEqual([['notif', { updatedAt: 1000 }]]);
  });

  it('refuses an id outside the whitelist', async () => {
    await recordRecentFeature({ id: 'notif' });
    await recordRecentFeature({ id: 'backup' as 'notif' });
    expect(await readIds()).toEqual(['notif']);
  });

  it('clears all records, and a later use starts a new list', async () => {
    for (const id of RECENT_FEATURE_IDS) await recordRecentFeature({ id });
    expect(await readIds()).toHaveLength(RECENT_FEATURE_IDS.length);
    await clearRecentFeatures();
    expect(await readIds()).toEqual([]);
    await recordRecentFeature({ id: 'device' });
    expect(await readIds()).toEqual(['device']);
  });

  it('is empty after App Reset', async () => {
    await recordRecentFeature({ id: 'notif' });
    expect(await readIds()).toEqual(['notif']);
    await clearAllMapStoresForAppReset();
    expect(await readIds()).toEqual([]);
  });

  describe('a category left for one of its pages', () => {
    it('keeps the page and drops the category', async () => {
      await recordRecentFeature({ id: 'notif' });
      await recordRecentFeature({ id: 'network' });
      await recordRecentFeature({ id: 'customRpc', supersedes: 'network' });
      expect(await readIds()).toEqual(['customRpc', 'notif']);
    });

    it('puts an earlier use of the category back where it was', async () => {
      await recordRecentFeature({ id: 'network' });
      await recordRecentFeature({ id: 'notif' });
      await recordRecentFeature({ id: 'network' });
      await recordRecentFeature({ id: 'customRpc', supersedes: 'network' });
      expect(await readIds()).toEqual(['customRpc', 'notif', 'network']);
    });

    it('leaves the category alone once another feature came between', async () => {
      await recordRecentFeature({ id: 'network' });
      await recordRecentFeature({ id: 'notif' });
      await recordRecentFeature({ id: 'customRpc', supersedes: 'network' });
      expect(await readIds()).toEqual(['customRpc', 'notif', 'network']);
    });

    it('does not bring a cleared category back', async () => {
      await recordRecentFeature({ id: 'network' });
      await recordRecentFeature({ id: 'network' });
      await clearRecentFeatures();
      await recordRecentFeature({ id: 'customRpc', supersedes: 'network' });
      expect(await readIds()).toEqual(['customRpc']);
    });
  });

  it('neither reads nor writes in travel mode', async () => {
    await recordRecentFeature({ id: 'notif' });
    expect(await readIds()).toEqual(['notif']);

    const real = await travelModeManager.getRuntimeEnvironment();
    const masked = {
      ...real,
      persistence: {
        ...real.persistence,
        run: async <T>({ onBlocked }: { onBlocked: () => T }) => onBlocked(),
      },
    } as unknown as typeof real;
    const spy = jest
      .spyOn(travelModeManager, 'getRuntimeEnvironment')
      .mockResolvedValue(masked);
    expect(await readIds()).toEqual([]);
    await recordRecentFeature({ id: 'device' });
    await clearRecentFeatures();
    spy.mockRestore();

    expect(await readIds()).toEqual(['notif']);
  });
});
