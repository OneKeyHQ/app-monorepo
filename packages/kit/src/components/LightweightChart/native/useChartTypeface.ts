// cspell:ignore Skia
import { useEffect, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { Image } from 'react-native';

import type { SkTypeface } from '@shopify/react-native-skia';

type IChartFont = {
  source: number;
  face?: SkTypeface | null;
  request?: Promise<SkTypeface | null>;
};

// Keep one copy of each requested face in the UI runtime across chart remounts.
const brand: IChartFont = {
  source:
    require('@onekeyhq/components/src/hocs/Provider/fonts/brand/BrandSans-Regular.ttf') as number,
};
const mono: IChartFont = {
  source:
    require('@onekeyhq/components/src/hocs/Provider/fonts/GeistMono-Regular.ttf') as number,
};

async function loadChartTypeface(source: number) {
  try {
    const uri = Image.resolveAssetSource(source)?.uri;
    if (!uri) return null;
    const data = await Skia.Data.fromURI(uri);
    return Skia.Typeface.MakeFreeTypeFaceFromData(data);
  } catch {
    // Keep the system font and allow another attempt on remount.
    return null;
  }
}

export function useChartTypeface(monospace = false) {
  const font = monospace ? mono : brand;
  const [loaded, setLoaded] = useState<{
    font: IChartFont;
    face: SkTypeface | null;
  }>(() => ({ font, face: font.face ?? null }));
  useEffect(() => {
    if (font.face) {
      setLoaded((prev) =>
        prev.font === font && prev.face === font.face
          ? prev
          : { font, face: font.face ?? null },
      );
      return;
    }
    setLoaded((prev) =>
      prev.font === font && prev.face === null ? prev : { font, face: null },
    );
    let mounted = true;
    font.request ??= loadChartTypeface(font.source).then((face) => {
      font.face = face;
      font.request = undefined;
      return face;
    });
    void font.request.then((face) => {
      if (mounted) setLoaded({ font, face });
    });
    return () => {
      mounted = false;
    };
  }, [font]);
  return loaded.font === font ? loaded.face : (font.face ?? null);
}
