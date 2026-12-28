import { EDeviceType } from '@onekeyfe/hd-shared';

import deviceHomeScreenUtils from './deviceHomeScreenUtils';
import imageUtils from './imageUtils';

jest.mock('./imageUtils', () => ({
  __esModule: true,
  default: {
    getBase64FromRequiredImageSource: jest.fn(),
    prefixBase64Uri: jest.fn((value: string) => value),
    processImageBlur: jest.fn(),
    resizeImage: jest.fn(),
    stripBase64UriPrefix: jest.fn((value: string) =>
      value.replace(/^data:image\/\w+;base64,/, ''),
    ),
  },
}));

const mockedImageUtils = jest.mocked(imageUtils);

describe('deviceHomeScreenUtils.buildCustomScreenHex', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([EDeviceType.Pro2, EDeviceType.Neo] as const)(
    'resizes a %s JPEG to the device wallpaper dimensions',
    async (deviceType) => {
      mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue(
        'data:image/jpeg;base64,AAAA',
      );
      mockedImageUtils.resizeImage.mockResolvedValue({
        hex: 'resized-jpeg-hex',
        uri: 'resized-jpeg-uri',
        width: 604,
        height: 1024,
        base64: 'resized-jpeg-base64',
      });
      mockedImageUtils.processImageBlur.mockResolvedValue({
        hex: 'blur-hex',
        width: 604,
        height: 1024,
      });

      await expect(
        deviceHomeScreenUtils.buildCustomScreenHex({
          dbDeviceId: `${deviceType}-device`,
          url: `https://example.com/${deviceType}-wallpaper.jpg`,
          deviceType,
          config: {
            names: [],
            size: { width: 604, height: 1024 },
            thumbnailSize: { width: 263, height: 263 },
          },
        }),
      ).resolves.toMatchObject({
        screenHex: '',
        screenBase64: 'resized-jpeg-base64',
        blurScreenHex: 'blur-hex',
      });
      expect(mockedImageUtils.resizeImage).toHaveBeenCalledWith(
        expect.objectContaining({
          width: 604,
          height: 1024,
          originW: 0,
          originH: 0,
          includeHex: false,
        }),
      );
      expect(mockedImageUtils.resizeImage).toHaveBeenCalledTimes(1);
    },
  );

  it('fails when a Protocol V2 wallpaper resize has no JPEG data', async () => {
    mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue(
      'data:image/jpeg;base64,AAAA',
    );
    mockedImageUtils.resizeImage.mockResolvedValue({
      hex: '',
      uri: '',
      width: 0,
      height: 0,
    });

    await expect(
      deviceHomeScreenUtils.buildCustomScreenHex({
        dbDeviceId: 'pro2-device',
        url: 'https://example.com/pro-wallpaper.jpg',
        deviceType: EDeviceType.Pro2,
        config: {
          names: [],
          size: { width: 604, height: 1024 },
          thumbnailSize: { width: 263, height: 263 },
        },
      }),
    ).rejects.toThrow('Pro2 wallpaper JPEG data is missing');
    expect(mockedImageUtils.processImageBlur).not.toHaveBeenCalled();
  });

  it('does not return Base64 for a legacy color-screen device', async () => {
    mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue(
      'data:image/jpeg;base64,QUJD',
    );
    mockedImageUtils.resizeImage.mockResolvedValue({
      hex: 'thumbnail-hex',
      uri: 'thumbnail-uri',
      width: 200,
      height: 200,
    });
    mockedImageUtils.processImageBlur.mockResolvedValue({
      hex: 'blur-hex',
      width: 480,
      height: 800,
    });

    await expect(
      deviceHomeScreenUtils.buildCustomScreenHex({
        dbDeviceId: 'pro-device',
        url: 'https://example.com/pro-wallpaper.jpg',
        deviceType: EDeviceType.Pro,
        isUserUpload: true,
        config: {
          names: [],
          size: { width: 480, height: 800 },
          thumbnailSize: { width: 200, height: 200 },
        },
      }),
    ).resolves.toMatchObject({
      screenHex: '414243',
      screenBase64: undefined,
      thumbnailHex: 'thumbnail-hex',
      blurScreenHex: 'blur-hex',
    });
  });
});

describe('deviceHomeScreenUtils.buildCustomThemeIconBase64', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    [undefined, 40],
    [32, 32],
  ])(
    'uses the supplied theme radius %s or the Pro 2 default and strips the data URI prefix',
    async (radius, expected) => {
      mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue(
        'data:image/png;base64,BBBB',
      );
      mockedImageUtils.resizeImage.mockResolvedValue({
        hex: '',
        uri: 'resized-icon-uri',
        width: 255,
        height: 255,
        base64: 'data:image/jpeg;base64,Q1VTVE9NX0lDT04=',
      });

      await expect(
        deviceHomeScreenUtils.buildCustomThemeIconBase64({
          url: 'data:image/png;base64,BBBB',
          sizeInfo: { width: 255, height: 255, radius },
        }),
      ).resolves.toBe('Q1VTVE9NX0lDT04=');

      expect(mockedImageUtils.resizeImage).toHaveBeenCalledWith(
        expect.objectContaining({
          width: 255,
          height: 255,
          originW: 0,
          originH: 0,
          isMonochrome: false,
          cornerRadius: expected,
          cornerBackgroundColor: '#000000',
          includeHex: false,
        }),
      );
      expect(mockedImageUtils.processImageBlur).not.toHaveBeenCalled();
    },
  );

  it('throws when theme icon image data or resized JPEG base64 is missing', async () => {
    mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue('');
    await expect(
      deviceHomeScreenUtils.buildCustomThemeIconBase64({
        url: 'https://example.com/missing.png',
        sizeInfo: { width: 255, height: 255 },
      }),
    ).rejects.toThrow('Error theme icon image data is missing');

    mockedImageUtils.getBase64FromRequiredImageSource.mockResolvedValue(
      'data:image/png;base64,BBBB',
    );
    mockedImageUtils.resizeImage.mockResolvedValue({
      hex: '',
      uri: '',
      width: 255,
      height: 255,
    });
    await expect(
      deviceHomeScreenUtils.buildCustomThemeIconBase64({
        url: 'https://example.com/empty-base64.png',
        sizeInfo: { width: 255, height: 255 },
      }),
    ).rejects.toThrow('Pro2 theme icon JPEG data is missing');
  });
});
