import { checkIsOneKeyDomain } from '.';

const mockGetEndpointsMap = jest.fn<Promise<Record<string, string>>, []>();

jest.mock('@onekeyhq/shared/src/config/endpointsMap', () => ({
  getEndpointsMap: () => mockGetEndpointsMap(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDev: false,
    isWebEmbed: false,
  },
}));

describe('checkIsOneKeyDomain', () => {
  beforeEach(() => {
    mockGetEndpointsMap.mockReset().mockResolvedValue({
      wallet: 'https://wallet.onekeycn.com',
      custom: 'https://allow.example:9443',
    });
  });

  it.each([
    'chrome-extension://wallet.onekeycn.com/asset.bin',
    'file://wallet.onekeycn.com/asset.bin',
    'wss://wallet.onekeycn.com/socket',
    'ftp://wallet.onekeycn.com/file',
    'data:text/plain,public',
    'not-a-valid-url',
  ])(
    'rejects non-HTTP(S) or invalid URL without reading endpoints: %s',
    async (url) => {
      await expect(checkIsOneKeyDomain(url)).resolves.toBe(false);
      expect(mockGetEndpointsMap).not.toHaveBeenCalled();
    },
  );

  it('matches exact host and port for http and https destinations', async () => {
    await expect(
      checkIsOneKeyDomain('https://wallet.onekeycn.com/api/v1/health'),
    ).resolves.toBe(true);
    await expect(
      checkIsOneKeyDomain('http://wallet.onekeycn.com/api/v1/health'),
    ).resolves.toBe(true);
    await expect(
      checkIsOneKeyDomain('https://allow.example:9443/health'),
    ).resolves.toBe(true);
    await expect(
      checkIsOneKeyDomain('https://wallet.onekeycn.com.evil.invalid/health'),
    ).resolves.toBe(false);
    await expect(
      checkIsOneKeyDomain('https://allow.example/health'),
    ).resolves.toBe(false);
  });
});
