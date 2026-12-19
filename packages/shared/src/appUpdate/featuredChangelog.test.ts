import {
  MAX_FEATURED_CHANGELOG_VERSIONS,
  buildFeaturedChangelogs,
  getFeaturedChangelogForEntry,
  getFeaturedChangelogForVersion,
  getFeaturedChangelogKey,
  normalizeFeaturedChangelog,
} from './featuredChangelog';

const mockPlatformEnv: { version?: string; bundleVersion?: string } = {
  version: '1.0.0',
  bundleVersion: '1',
};
jest.mock('../platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));

const media = { mediaUrl: 'https://cdn.onekey.so/a.png', mediaType: 'image' };

describe('Featured Changelog action normalization', () => {
  test('next drops any stale label and jump so the final page can only finish', () => {
    const result = normalizeFeaturedChangelog(
      {
        version: '6.6.0',
        features: [
          {
            ...media,
            ctaAction: 'next',
            ctaText: 'Try it',
            href: 'https://onekey.so',
            mode: 3,
            payload: 'https://onekey.so',
          },
        ],
      },
      '6.6.0',
    );
    expect(result?.features).toEqual([
      { ...media, ctaAction: 'next', title: undefined, description: undefined },
    ]);
  });
  test('legacy features retain their label and link; invalid media is excluded', () => {
    const result = normalizeFeaturedChangelog({
      version: '6.6.0',
      features: [
        { ...media, href: 'https://onekey.so', ctaText: 'Visit' },
        { ...media, mediaUrl: 'http://example.com/a.png', ctaAction: 'next' },
      ],
    });
    expect(result?.features).toHaveLength(1);
    expect(result?.features[0]).toMatchObject({
      href: 'https://onekey.so',
      ctaText: 'Visit',
    });
    expect(result?.features[0].ctaAction).toBeUndefined();
  });

  test('keeps valid features after invalid entries while limiting the result to ten', () => {
    const result = normalizeFeaturedChangelog({
      version: '6.6.0',
      features: [
        ...Array.from({ length: 10 }, () => ({
          ...media,
          mediaUrl: 'http://example.com/invalid.png',
        })),
        ...Array.from({ length: 11 }, (_, index) => ({
          ...media,
          title: `Feature ${index}`,
        })),
      ],
    });
    expect(result?.features).toHaveLength(10);
    expect(result?.features[0].title).toBe('Feature 0');
    expect(result?.features[9].title).toBe('Feature 9');
  });
});

describe('versioned Featured Changelog storage', () => {
  const card = (version: string) => ({
    version,
    features: [
      {
        mediaUrl: `https://cdn.onekey.so/${version}.png`,
        mediaType: 'image' as const,
      },
    ],
  });

  it('reads the entry for the exact version', () => {
    const state = { featuredChangelogs: { '1.0.0': card('1.0.0') } };
    expect(getFeaturedChangelogForVersion(state, '1.0.0')).toEqual(
      card('1.0.0'),
    );
    expect(getFeaturedChangelogForVersion(state, '2.0.0')).toBeUndefined();
    expect(getFeaturedChangelogForVersion(state, undefined)).toBeUndefined();
  });

  it('falls back to the legacy slot only when its version matches', () => {
    const state = { featuredChangelog: card('1.0.0') };
    expect(getFeaturedChangelogForVersion(state, '1.0.0')).toEqual(
      card('1.0.0'),
    );
    expect(getFeaturedChangelogForVersion(state, '9906.15.1')).toBeUndefined();
  });

  it('treats an explicit null entry as removed, without legacy fallback', () => {
    const state = {
      featuredChangelog: card('1.0.0'),
      featuredChangelogs: { '1.0.0': null },
    };
    expect(getFeaturedChangelogForVersion(state, '1.0.0')).toBeUndefined();
  });

  it('migrates the legacy slot only for a priority version', () => {
    expect(
      buildFeaturedChangelogs({ featuredChangelog: card('1.0.0') }, {}, [
        '1.0.0',
      ]),
    ).toEqual({ '1.0.0': card('1.0.0') });
    expect(
      buildFeaturedChangelogs({ featuredChangelog: card('9906.15.1') }, {}, [
        '1.0.0',
      ]),
    ).toEqual({});
  });

  it('applies updates, including explicit null removals', () => {
    expect(
      buildFeaturedChangelogs(
        { featuredChangelogs: { '1.0.0': card('1.0.0') } },
        { '2.0.0': null },
        ['1.0.0', '2.0.0'],
      ),
    ).toEqual({ '1.0.0': card('1.0.0'), '2.0.0': null });
  });

  it(`caps the map at ${MAX_FEATURED_CHANGELOG_VERSIONS} versions, keeping priority versions first`, () => {
    const result = buildFeaturedChangelogs(
      {
        featuredChangelogs: {
          '1.0.0': card('1.0.0'),
          '1.1.0': card('1.1.0'),
          '1.2.0': card('1.2.0'),
          '9906.15.1': card('9906.15.1'),
        },
      },
      { '2.0.0': card('2.0.0') },
      ['1.0.0', '2.0.0', undefined, '1.0.0'],
    );
    expect(Object.keys(result)).toHaveLength(MAX_FEATURED_CHANGELOG_VERSIONS);
    // Priority versions first, then the newest remaining version.
    expect(result).toEqual({
      '1.0.0': card('1.0.0'),
      '2.0.0': card('2.0.0'),
      '9906.15.1': card('9906.15.1'),
    });
  });
});

describe('Featured Changelog entry keys', () => {
  const card = (title: string) => ({
    version: '1.0.0',
    features: [
      {
        title,
        mediaUrl: 'https://cdn.onekey.so/a.png',
        mediaType: 'image' as const,
      },
    ],
  });

  it('keys an OTA target by app and bundle version', () => {
    expect(getFeaturedChangelogKey('1.0.0')).toBe('1.0.0');
    expect(getFeaturedChangelogKey('1.0.0', '5')).toBe('1.0.0+5');
    expect(getFeaturedChangelogKey(undefined, '5')).toBeUndefined();
  });

  it('reads the OTA key for an OTA target and the version key for a package', () => {
    const featuredChangelogs = { '1.0.0': card('package'), '1.0.0+5': null };
    expect(
      getFeaturedChangelogForEntry(
        { latestVersion: '1.0.0', jsBundleVersion: '5', featuredChangelogs },
        true,
      ),
    ).toBeUndefined();
    expect(
      getFeaturedChangelogForEntry(
        { latestVersion: '1.0.0', featuredChangelogs },
        true,
      ),
    ).toEqual(card('package'));
  });

  it('uses legacy OTA cards only for their target or the matching running bundle', () => {
    const ota = card('legacy OTA');
    const installed = card('package');
    const state = {
      latestVersion: '1.0.0',
      jsBundleVersion: '5',
      featuredChangelog: ota,
      featuredChangelogs: { '1.0.0': installed },
    };
    expect(getFeaturedChangelogForEntry(state, true)).toEqual(ota);
    expect(getFeaturedChangelogForEntry(state, false)).toEqual(installed);
    expect(
      getFeaturedChangelogForEntry({ ...state, featuredChangelogs: {} }, false),
    ).toBeUndefined();

    const running = { ...state, jsBundleVersion: '1' };
    expect(getFeaturedChangelogForEntry(running, false)).toEqual(ota);
    const removed = {
      ...running,
      featuredChangelogs: { ...state.featuredChangelogs, '1.0.0+1': null },
    };
    expect(getFeaturedChangelogForEntry(removed, true)).toBeUndefined();
    expect(getFeaturedChangelogForEntry(removed, false)).toBeUndefined();
    expect(buildFeaturedChangelogs(removed, {}, ['1.0.0+1'])).toEqual(
      removed.featuredChangelogs,
    );
  });

  it('migrates legacy OTA cards by bundle key and keeps priority entries within the cap', () => {
    const ota = card('legacy OTA');
    const installed = card('package');
    const target = card('pending');
    const state = {
      latestVersion: '1.0.0',
      jsBundleVersion: '1',
      featuredChangelog: ota,
      featuredChangelogs: { '1.0.0': installed, '9.0.0': card('old') },
    };
    const priorityKeys = ['1.0.0', '1.0.0+1', '1.0.0+5'];
    expect(
      buildFeaturedChangelogs(state, { '1.0.0+5': target }, priorityKeys),
    ).toEqual({ '1.0.0': installed, '1.0.0+1': ota, '1.0.0+5': target });
    const updated = card('already mapped');
    expect(
      buildFeaturedChangelogs(
        {
          ...state,
          featuredChangelogs: {
            ...state.featuredChangelogs,
            '1.0.0+1': updated,
          },
        },
        { '1.0.0+5': target },
        priorityKeys,
      )['1.0.0+1'],
    ).toEqual(updated);
  });

  it('reads a new package changelog despite an old OTA version in the snapshot', () => {
    const packageCard = { ...card('force update'), version: '2.0.0' };
    expect(
      getFeaturedChangelogForEntry(
        {
          latestVersion: '2.0.0',
          jsBundleVersion: '5',
          featuredChangelogs: { '2.0.0': packageCard },
        },
        true,
      ),
    ).toEqual(packageCard);
    const legacy = {
      latestVersion: '2.0.0',
      jsBundleVersion: '5',
      featuredChangelog: packageCard,
    };
    expect(getFeaturedChangelogForEntry(legacy, true)).toEqual(packageCard);
    expect(buildFeaturedChangelogs(legacy, {}, ['2.0.0'])).toEqual({
      '2.0.0': packageCard,
    });
  });

  it("What's New prefers the running OTA bundle's entry, including null", () => {
    expect(
      getFeaturedChangelogForEntry(
        {
          featuredChangelogs: {
            '1.0.0': card('package'),
            '1.0.0+1': card('ota'),
          },
        },
        false,
      ),
    ).toEqual(card('ota'));
    expect(
      getFeaturedChangelogForEntry(
        { featuredChangelogs: { '1.0.0': card('package'), '1.0.0+1': null } },
        false,
      ),
    ).toBeUndefined();
    expect(
      getFeaturedChangelogForEntry(
        { featuredChangelogs: { '1.0.0': card('package') } },
        false,
      ),
    ).toEqual(card('package'));
  });
});
