import { EDeviceType } from '@onekeyfe/hd-shared';

import { OneKeyLocalError } from '../errors/errors/localError';
import { PRO2_THEME_HERO_ICON_RADIUS } from '../hardware/themeSdkTypes';
import { defaultLogger } from '../logger/logger';

import { isProtocolV2ProductType } from './hardwareDeviceTypes';
import imageUtils from './imageUtils';

import type { IResizeImageResult } from './imageUtils';
import type { IDeviceType } from '@onekeyfe/hd-core';
import type { ImageSourcePropType } from 'react-native';

const HAS_MONOCHROME_SCREEN: Partial<Record<IDeviceType, boolean>> = {
  [EDeviceType.Classic]: true,
  [EDeviceType.Classic1s]: true,
  [EDeviceType.ClassicPure]: true,
  [EDeviceType.Mini]: true,
};

export const T1_HOME_SCREEN_DEFAULT_IMAGES = [
  'blank',
  'original',
  'bitcoin_shade',
  'bitcoin_full',
  'ethereum',
  'bitcoin_b',
  'doge',
  'coffee',
  'carlos',
  'einstein',
  'anonymous',
  'piggy',
  'nyancat',
  'dogs',
  'pacman',
  'tetris',
  'tothemoon',
  'xrc',
];

export const DEFAULT_T1_HOME_SCREEN_INFORMATION: {
  width: number;
  height: number;
  supports: Array<'png' | 'jpeg'>;
} = { width: 128, height: 64, supports: ['png', 'jpeg'] };

const deviceModelInformation: Partial<
  Record<
    IDeviceType,
    { width: number; height: number; supports: Array<'png' | 'jpeg'> }
  >
> = {
  [EDeviceType.Classic]: { ...DEFAULT_T1_HOME_SCREEN_INFORMATION },
  [EDeviceType.Classic1s]: { ...DEFAULT_T1_HOME_SCREEN_INFORMATION },
  [EDeviceType.ClassicPure]: { ...DEFAULT_T1_HOME_SCREEN_INFORMATION },
  [EDeviceType.Mini]: { ...DEFAULT_T1_HOME_SCREEN_INFORMATION },
};

function isMonochromeScreen(deviceModelInternal: IDeviceType): boolean {
  return HAS_MONOCHROME_SCREEN[deviceModelInternal] ?? false;
}

// const toig = (imageData: ImageData, deviceModelInternal: IDeviceType) => {
//   if (!deviceModelInformation[deviceModelInternal]) {
//     throw new OneKeyLocalError(
//       `imageToCanvas ERROR: Device model not supported: ${deviceModelInternal}`,
//     );
//   }
//   const { width, height } = deviceModelInformation[deviceModelInternal];

//   const pixels = range(height)
//     .map((row) =>
//       range(width).map((col) => {
//         const i = row * width + col;
//         const r = imageData.data[4 * i];
//         const g = imageData.data[4 * i + 1];
//         const b = imageData.data[4 * i + 2];

//         return toGrayScale(r, g, b);
//       }),
//     )
//     .flat();

//   // Pack two grayscale pixels into one byte (each pixel is 4 bits)
//   const bytes = [];
//   for (let i = 0; i < pixels.length; i += 2) {
//     const even = pixels[i];
//     const odd = pixels[i + 1];

//     // Use the even pixel for the higher 4 bits and odd pixel for the lower 4 bits.
//     // eslint-disable-next-line no-bitwise
//     const packedByte = ((even & 0xf0) >> 4) | (odd & 0xf0);
//     bytes.push(packedByte);
//   }

//   const packed = deflateRaw(Uint8Array.from(bytes), {
//     level: 9,
//     windowBits: 10,
//   });

//   // https://github.com/trezor/trezor-firmware/blob/master/docs/misc/toif.md
//   let header = '544f4947'; // 'TOIG' (indicating grayscale mode)
//   header += rightPad(4, width.toString(16));
//   header += rightPad(4, height.toString(16));
//   let length = Number(packed.length).toString(16);
//   if (length.length % 2 > 0) {
//     length = evenPad(length);
//   }
//   length = chunkString(2, length).reverse().join('');
//   header += rightPad(8, length);

//   return header + byteArrayToHexString(packed);
// };

async function imagePathToHex(
  base64OrUri: string,
  deviceType: IDeviceType,
): Promise<string> {
  if (!deviceModelInformation[deviceType]) {
    throw new OneKeyLocalError(
      `imagePathToHex ERROR: Device model not supported: ${deviceType}`,
    );
  }
  const { width, height } = deviceModelInformation[deviceType] || {
    ...DEFAULT_T1_HOME_SCREEN_INFORMATION,
  };

  const base64 = await imageUtils.getBase64FromImageUri({
    uri: base64OrUri,
  });
  if (!base64) {
    throw new OneKeyLocalError('imagePathToHex ERROR: base64 is null');
  }

  // image can be loaded to device without modifications -> it is in original quality
  if (!HAS_MONOCHROME_SCREEN[deviceType]) {
    // convert base64 to blob
    const buffer = Buffer.from(base64.base64Uri, 'base64');
    return buffer.toString('hex');
  }

  /*
   * However, this method accepts the Canvas format which changes the quality of image
   */
  //   const blob = await response.blob();
  //   const blobUrl = URL.createObjectURL(blob);

  // **** T2, T3 model
  //   if (
  //     [DeviceModelInternal.T2B1, DeviceModelInternal.T3B1].includes(
  //       deviceModelInternal,
  //     )
  //   ) {
  //     return toig(imageData, deviceModelInternal);
  //   }

  // **** T1 model
  // DeviceModelInternal.T1B1
  return imageUtils.base64ImageToBitmap({
    base64: base64.base64Uri,
    width,
    height,
  });
}

type IDeviceHomeScreenSizeInfo = {
  width: number;
  height: number;
  radius?: number;
};
type IDeviceHomeScreenConfig = {
  names: string[];
  size?: IDeviceHomeScreenSizeInfo;
  thumbnailSize?: IDeviceHomeScreenSizeInfo;
};

async function buildCustomScreenHex({
  dbDeviceId: _dbDeviceId,
  url,
  deviceType,
  isUserUpload,
  config,
  compress,
}: {
  dbDeviceId: string;
  url: string | undefined;
  deviceType: IDeviceType;
  isUserUpload?: boolean;
  config?: IDeviceHomeScreenConfig;
  compress?: number;
}) {
  const base64Uri =
    (await imageUtils.getBase64FromRequiredImageSource(url, (...args) => {
      defaultLogger.hardware.homescreen.getBase64FromRequiredImageSource(
        ...args,
      );
    })) || '';
  if (!base64Uri) {
    throw new OneKeyLocalError('Error base64Uri not defined');
  }

  if (isMonochromeScreen(deviceType)) {
    const customHex = await imagePathToHex(base64Uri, deviceType);
    return {
      screenHex: customHex,
      screenBase64: undefined,
      thumbnailHex: undefined,
      blurScreenHex: undefined,
    };
  }

  if (!config || !config.size) {
    return {
      screenHex: '',
      screenBase64: undefined,
      thumbnailHex: undefined,
      blurScreenHex: undefined,
    };
  }

  const isProtocolV2Product = isProtocolV2ProductType(deviceType);
  let imgThumb: IResizeImageResult | undefined;
  if (config.thumbnailSize && !isProtocolV2Product) {
    imgThumb = await imageUtils.resizeImage({
      uri: base64Uri,

      width: config.thumbnailSize?.width ?? config.size?.width,
      height: config.thumbnailSize?.height ?? config.size?.height,

      originW: config.size?.width,
      originH: config.size?.height,
      isMonochrome: false,
      compress,
      cornerRadius: config.thumbnailSize?.radius ?? config.size?.radius ?? 0,
    });
  }

  let screenHex = '';
  let screenBase64 = '';
  let screenBase64Uri = '';

  // check image type error in background service
  const errorType = ['data:image/png;', 'data:image/gif;'];
  let hasConvertType = false;
  for (const type of errorType) {
    if (base64Uri.startsWith(type)) {
      hasConvertType = true;
      break;
    }
  }

  // TODO: Remove the Pro2-specific conversion after Dashboard provides native
  // 604x1024 Pro2 wallpaper assets instead of the current 480x800 Pro assets.
  const shouldResizeFullScreen =
    isProtocolV2Product || (!isUserUpload && hasConvertType);

  if (shouldResizeFullScreen) {
    const shouldDetectOriginSize = isProtocolV2Product;
    const imgScreen = await imageUtils.resizeImage({
      uri: base64Uri,

      width: config.size?.width,
      height: config.size?.height,

      originW: shouldDetectOriginSize ? 0 : config.size?.width,
      originH: shouldDetectOriginSize ? 0 : config.size?.height,
      isMonochrome: false,
      compress,
      cornerRadius: config.size?.radius ?? 0,
      includeHex: !isProtocolV2Product,
    });
    screenHex = isProtocolV2Product ? '' : imgScreen.hex;
    if (isProtocolV2Product && !imgScreen.base64) {
      throw new OneKeyLocalError('Pro2 wallpaper JPEG data is missing');
    }
    screenBase64 = imageUtils.stripBase64UriPrefix(
      imgScreen.base64 || base64Uri,
    );
    screenBase64Uri = imageUtils.prefixBase64Uri(screenBase64, 'image/jpeg');
  } else {
    screenBase64 = imageUtils.stripBase64UriPrefix(base64Uri);
    screenHex = Buffer.from(screenBase64, 'base64').toString('hex');
    screenBase64Uri = imageUtils.prefixBase64Uri(screenBase64, 'image/jpeg');
  }

  const blurScreen = await imageUtils.processImageBlur({
    base64Data: screenBase64Uri,
  });

  return {
    screenHex,
    screenBase64: isProtocolV2Product ? screenBase64 : undefined,
    thumbnailHex: imgThumb?.hex,
    blurScreenHex: blurScreen.hex,
  };
}

async function buildCustomThemeIconBase64({
  url,
  sizeInfo,
  compress,
}: {
  url: ImageSourcePropType | string | undefined;
  sizeInfo: IDeviceHomeScreenSizeInfo;
  compress?: number;
}): Promise<string> {
  const base64Uri =
    (await imageUtils.getBase64FromRequiredImageSource(url, (...args) => {
      defaultLogger.hardware.homescreen.getBase64FromRequiredImageSource(
        ...args,
      );
    })) || '';
  if (!base64Uri) {
    throw new OneKeyLocalError('Error theme icon image data is missing');
  }

  const resized = await imageUtils.resizeImage({
    uri: base64Uri,
    width: sizeInfo.width,
    height: sizeInfo.height,
    originW: 0,
    originH: 0,
    isMonochrome: false,
    compress,
    cornerRadius: sizeInfo.radius ?? PRO2_THEME_HERO_ICON_RADIUS,
    cornerBackgroundColor: '#000000',
    includeHex: false,
  });

  if (!resized.base64) {
    throw new OneKeyLocalError('Pro2 theme icon JPEG data is missing');
  }

  return imageUtils.stripBase64UriPrefix(resized.base64);
}

export default {
  imagePathToHex,
  isMonochromeScreen,
  buildCustomScreenHex,
  buildCustomThemeIconBase64,
};
