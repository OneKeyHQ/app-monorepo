import { parseTikTokAttributionConfig } from './config';

const value = {
  version: 1,
  enabled: true,
  revision: 3,
  expiresAt: 1000,
  measurementMode: 'nonTrackingInstall',
  ios: {
    appIds: [
      '7000000000000000001',
      '7000000000000000002',
      '7000000000000000001',
    ],
    sdkAccessToken: 'test-sdk-credential',
  },
  android: { appIds: ['123'], sdkAccessToken: 'test-android-credential' },
};

it('preserves large App IDs as strings and deduplicates in original order', () => {
  expect(
    parseTikTokAttributionConfig({ value, platform: 'ios', now: 1 })?.appIds,
  ).toEqual(['7000000000000000001', '7000000000000000002']);
  expect(
    parseTikTokAttributionConfig({ value, platform: 'android', now: 1 })
      ?.appIds,
  ).toEqual(['123']);
});

it.each([
  { ...value, enabled: false },
  { ...value, expiresAt: 1 },
  { ...value, measurementMode: 'tracking' },
  { ...value, ios: undefined },
  { ...value, ios: { ...value.ios, appIds: ['1,2'] } },
  { ...value, ios: { ...value.ios, appIds: ['9223372036854775808'] } },
  { ...value, ios: { ...value.ios, appIds: [123] } },
])('rejects invalid, expired or disabled configuration', (invalid) => {
  expect(
    parseTikTokAttributionConfig({ value: invalid, platform: 'ios', now: 1 }),
  ).toBeUndefined();
});
