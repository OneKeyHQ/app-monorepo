// cspell:ignore Skia
import { useEffect, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';

import type { SkImage } from '@shopify/react-native-skia';

export function usePackTexture(uri: string | undefined, onError?: () => void) {
  const [image, setImage] = useState<{ source: string; texture: SkImage }>();
  useEffect(() => {
    if (!uri) return;
    let active = true;
    void Skia.Data.fromURI(uri)
      .then((data) => {
        if (!active) return;
        const decoded = Skia.Image.MakeImageFromEncoded(data);
        if (decoded) setImage({ source: uri, texture: decoded });
        else onError?.();
      })
      .catch(() => {
        if (active) onError?.();
      });
    return () => {
      active = false;
    };
  }, [uri, onError]);
  return !uri || image?.source === uri ? image?.texture : undefined;
}
