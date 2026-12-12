import { memo } from 'react';

import { Image as NativeImage } from 'react-native';

import { Image } from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

const packArt: Partial<Record<string, number>> = {
  'soccer-canary-testnet': require('./artwork/emerald.png'),
  'pandora-28': require('./artwork/bronze.png'),
  'pandora-48': require('./artwork/silver.png'),
  'pandora-88': require('./artwork/gold.png'),
  'pandora-88-plus': require('./artwork/pandora-88-plus.png'),
  'pandora-248': require('./artwork/violet.png'),
  'entei-pack': require('./artwork/ruby.png'),
  'soar-pack': require('./artwork/cobalt.png'),
};
const defaultArt: number = require('./artwork/graphite.png');

export function getPackArtwork(slug: string) {
  return packArt[slug] ?? defaultArt;
}

export function preloadPackCovers(packs: IGachaDemoPack[]) {
  // Metro serves bundled artwork over HTTP in development.
  const assets = new Set(packs.map(({ slug }) => getPackArtwork(slug)));
  const sources = Array.from(assets).flatMap((asset) => {
    const uri = NativeImage.resolveAssetSource(asset)?.uri;
    return uri && /^https?:\/\//.test(uri)
      ? [{ uri, optimize: false as const }]
      : [];
  });
  void Image.preloadImages(sources);
}

export const PackArtwork = memo(function PackArtwork({
  pack,
  fill,
}: {
  pack: IGachaDemoPack;
  fill?: boolean;
}) {
  return (
    <Image
      accessibilityLabel={pack.name}
      width="100%"
      {...(fill ? { height: '100%' as const } : { aspectRatio: 0.68 })}
      source={getPackArtwork(pack.slug)}
      contentFit="contain"
    />
  );
});
