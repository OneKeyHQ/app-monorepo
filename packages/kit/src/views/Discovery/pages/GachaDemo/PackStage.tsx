import { useReducedMotion } from 'react-native-reanimated';

import { Icon, Image, Stack } from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { InspectCard } from './InspectCard';
import { PackArtwork } from './PackArtwork';

import type { IDemoDraw } from './catalog';
import type { NativeGesture } from 'react-native-gesture-handler';

export function PackStage({
  draw,
  pack,
  scrollGesture,
}: {
  draw?: IDemoDraw;
  pack: IGachaDemoPack;
  scrollGesture: NativeGesture;
}) {
  const reduced = useReducedMotion();
  let artwork = <PackArtwork fill pack={pack} />;
  if (draw) {
    artwork = reduced ? (
      <Image
        key={draw.card.tokenId}
        width="100%"
        height="100%"
        source={{ uri: draw.card.frontImageUrl }}
        accessibilityLabel={draw.card.name}
        contentFit="contain"
        loadingStrategy="skeleton"
        fallback={
          <Icon
            name="ImageSquareWavesOutline"
            size="$10"
            color="$iconSubdued"
          />
        }
      />
    ) : (
      <InspectCard
        key={draw.card.tokenId}
        card={draw.card}
        scrollGesture={scrollGesture}
      />
    );
  }
  return (
    <Stack
      width="100%"
      maxWidth={420}
      alignSelf="center"
      aspectRatio={1}
      overflow="hidden"
      borderRadius="$4"
    >
      {artwork}
    </Stack>
  );
}
