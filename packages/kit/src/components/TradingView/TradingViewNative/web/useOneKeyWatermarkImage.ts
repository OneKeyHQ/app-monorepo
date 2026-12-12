import { useEffect, useState } from 'react';

const ONEKEY_WATERMARK_ASSET =
  require('@onekeyhq/components/svg/illus/logo.svg') as
    | string
    | { default: string };
const ONEKEY_WATERMARK_URI =
  typeof ONEKEY_WATERMARK_ASSET === 'string'
    ? ONEKEY_WATERMARK_ASSET
    : ONEKEY_WATERMARK_ASSET.default;

// Decoded once for every chart, as the native chart keeps its watermark. Web
// remounts the chart on every interval change, and a chart that decoded the
// image again drew its first frame without the watermark.
let decodedWatermarkImage: HTMLImageElement | null = null;

/** The OneKey watermark, null until the first chart has decoded it. */
export function useOneKeyWatermarkImage() {
  const [image, setImage] = useState(() => decodedWatermarkImage);
  useEffect(() => {
    if (image) {
      return undefined;
    }
    const nextImage = new Image();
    let isActive = true;
    nextImage.onload = () => {
      decodedWatermarkImage = nextImage;
      if (isActive) {
        setImage(nextImage);
      }
    };
    nextImage.src = ONEKEY_WATERMARK_URI;
    return () => {
      isActive = false;
    };
  }, [image]);
  return image;
}
