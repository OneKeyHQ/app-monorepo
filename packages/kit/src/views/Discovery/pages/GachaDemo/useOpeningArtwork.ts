// cspell:ignore Skia
import { useEffect, useMemo, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { Image } from 'react-native';

import { loadCardDetails } from './catalog';
import { openingShader } from './openingShader';
import { getPackArtwork } from './PackArtwork';
import { usePackTexture } from './usePackTexture';

export function useOpeningArtwork(
  slug: string,
  cardUrl: string | undefined,
  tokenId: string | undefined,
  backLocked: boolean,
  enabled: boolean,
  onError: () => void,
) {
  const effect = useMemo(
    () => (enabled ? Skia.RuntimeEffect.Make(openingShader) : null),
    [enabled],
  );
  const foil = usePackTexture(
    enabled ? Image.resolveAssetSource(getPackArtwork(slug))?.uri : undefined,
    onError,
  );
  const [backUrl, setBackUrl] = useState<string>();
  useEffect(() => {
    if (!enabled || !tokenId || backLocked) return;
    const controller = new AbortController();
    void loadCardDetails(tokenId, controller.signal)
      .then(({ backImageUrl }) => {
        if (!controller.signal.aborted && backImageUrl)
          setBackUrl(backImageUrl);
      })
      .catch(() => {
        // A reverse photo is optional. The front alone can complete a reveal.
      });
    return () => controller.abort();
  }, [enabled, tokenId, backLocked]);
  // Freeze the reverse at the flash so a slow photo cannot pop in halfway through a turn.
  const back = usePackTexture(backLocked ? undefined : backUrl);
  const prize = usePackTexture(enabled ? cardUrl : undefined, onError);
  return { effect, foil, prize, back };
}
