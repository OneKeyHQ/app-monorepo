import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  recipientBlockieVisual,
  recipientIdentityRow,
  recipientSearchListKey,
  recipientWalletAccountTitle,
  recipientWalletBadgeVisual,
} from './recipientNativeList';

import type { LeadingVisual } from '@onekeyfe/react-native-native-list';

/*
yarn jest packages/kit/src/views/Send/pages/SendDataInput/recipientNativeList.test.ts
*/

const ADDRESS = '0x96223d67518AAedcBed163098fA4BC3fa2384F4f';

describe('recipientWalletAccountTitle', () => {
  it('lets the wallet give way and caps the account at 70% of the line', () => {
    const { title, titleSegments } = recipientWalletAccountTitle({
      walletName: 'Main wallet',
      accountName: 'Account #1',
      keepWalletName: false,
    });

    expect(title).toBe('Main wallet / Account #1');
    expect(titleSegments).toEqual([
      {
        text: 'Main wallet',
        tone: 'secondary',
        fontWeight: 'regular',
        shrink: true,
        maxWidthRatio: undefined,
      },
      { text: ' / ', tone: 'secondary', fontWeight: 'regular' },
      {
        text: 'Account #1',
        tone: 'primary',
        fontWeight: 'medium',
        shrink: false,
        maxWidthRatio: 0.7,
      },
    ]);
  });

  it('keeps the wallet whole and lets the account give way when the wallet matters', () => {
    const { titleSegments } = recipientWalletAccountTitle({
      walletName: 'Watch-only',
      accountName: 'Account #1',
      keepWalletName: true,
    });

    expect(titleSegments?.[0]).toMatchObject({
      shrink: false,
      maxWidthRatio: 0.7,
    });
    expect(titleSegments?.[2]).toMatchObject({
      shrink: true,
      maxWidthRatio: undefined,
    });
  });
});

describe('recipientIdentityRow', () => {
  it('titles an unnamed address with its short form and keeps the details to one line', () => {
    const row = recipientIdentityRow({
      key: 'a',
      address: ADDRESS,
      secondary: 'Ethereum · 2d',
    });

    expect(row.title).toBe('0x96223d...384F4f');
    expect(row.subtitle).toBe('Ethereum · 2d');
    expect(row.subtitleLines).toBe(1);
    expect(row.style?.image).toMatchObject({ width: 32, height: 32 });
  });

  it('wraps the full address and carries the title runs and glyph it is given', () => {
    const row = recipientIdentityRow({
      key: 'b',
      address: ADDRESS,
      name: 'Alice',
      secondary: ADDRESS,
      isFullAddress: true,
      titleLeadingIcon: { name: 'BookOpenOutline' },
      ...recipientWalletAccountTitle({
        walletName: 'Main wallet',
        accountName: 'Account #1',
        keepWalletName: false,
      }),
    });

    expect(row.subtitleLines).toBe(0);
    expect(row.title).toBe('Main wallet / Account #1');
    expect(row.titleSegments).toHaveLength(3);
    expect(row.titleLeadingIcon).toEqual({ name: 'BookOpenOutline' });
  });
});

describe('recipientWalletBadgeVisual', () => {
  const BADGE_BACKGROUND = '#FFFFFF';
  const badgeOf = (walletVisual: LeadingVisual | undefined) => {
    const visual = recipientWalletBadgeVisual({
      address: ADDRESS,
      walletVisual,
      badgeBackground: BADGE_BACKGROUND,
    });
    const overlays = 'overlays' in visual ? (visual.overlays ?? []) : [];
    return {
      visual,
      overlays,
      badge: overlays.find((overlay) => overlay.position === 'bottomRight'),
    };
  };

  it("names a hidden wallet's lock as the badge's own icon", () => {
    // A hidden wallet is drawn as an icon and has no image: a badge that only
    // carried the icon as its image's fallback drew an empty plate.
    const { visual, badge } = badgeOf({
      kind: 'wallet',
      backgroundColor: '#00000000',
      fallbackIcon: { name: 'LockSolid', tintColor: '#111111' },
      overlays: [],
    });

    expect(visual).toMatchObject(recipientBlockieVisual(ADDRESS));
    expect(badge).toMatchObject({
      name: 'LockSolid',
      tintColor: '#111111',
      backgroundColor: BADGE_BACKGROUND,
    });
    expect(badge?.image).toBeUndefined();
  });

  it("keeps a wallet's picture, with its icon to fall back on", () => {
    const image = { uri: 'asset://pro-black.png', width: 40, height: 40 };
    const { badge } = badgeOf({
      kind: 'wallet',
      shape: 'square',
      image,
      fallbackIcon: { name: 'LockSolid' },
      fallbackText: '',
    });

    expect(badge).toMatchObject({
      image,
      fallbackIcon: { name: 'LockSolid' },
      text: '',
    });
    // The icon stays the picture's fallback: named as well, it would replace
    // the picture's own slot on the platforms that draw one or the other.
    expect(badge?.name).toBeUndefined();
  });

  it("shows an emoji wallet's emoji", () => {
    const { badge } = badgeOf({ kind: 'wallet', fallbackText: '🐮' });

    expect(badge).toMatchObject({ text: '🐮' });
    expect(badge?.name).toBeUndefined();
  });

  it("keeps the wallet's top-left mark and drops its own corner badge", () => {
    const { overlays } = badgeOf({
      kind: 'wallet',
      fallbackIcon: { name: 'LockSolid' },
      overlays: [
        { position: 'topLeft', name: 'BtcOnlyMark' },
        { position: 'bottomRight', text: '2' },
      ],
    });

    expect(overlays.map((overlay) => overlay.position)).toEqual([
      'topLeft',
      'bottomRight',
    ]);
    expect(overlays[0]).toMatchObject({ name: 'BtcOnlyMark' });
    expect(overlays[1]).toMatchObject({ name: 'LockSolid' });
    expect(overlays[1].text).toBeUndefined();
  });

  it('leaves the avatar plain without a wallet', () => {
    expect(badgeOf(undefined).visual).toEqual(recipientBlockieVisual(ADDRESS));
    expect(badgeOf({ kind: 'icon', name: 'PeopleOutline' }).visual).toEqual(
      recipientBlockieVisual(ADDRESS),
    );
  });
});

describe('recipientSearchListKey', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('gives an Android list a key of its own for each applied search', () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);

    expect(recipientSearchListKey('b')).toBe(recipientSearchListKey('b'));
    expect(recipientSearchListKey('bf')).not.toBe(recipientSearchListKey('b'));
    // Clearing the search puts the rows back in their own order: a new list too.
    expect(recipientSearchListKey('')).toBeDefined();
    expect(recipientSearchListKey('')).not.toBe(recipientSearchListKey('b'));
  });

  it('leaves the list of the other platforms in place', () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', false);

    expect(recipientSearchListKey('b')).toBeUndefined();
    expect(recipientSearchListKey('')).toBeUndefined();
  });
});
