// cspell:ignore Skia
import { useEffect, useMemo, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { Image } from 'react-native';

import { loadCardDetails } from './catalog';
import { openingShader } from './openingShader';
import { getPackArtwork } from './PackArtwork';
import { preloadPackTextures, usePackTexture } from './usePackTexture';

import type { SkRuntimeEffect } from '@shopify/react-native-skia';

let cachedOpeningSource: string | undefined;
let cachedOpeningEffect: SkRuntimeEffect | null = null;

function getOpeningEffect() {
  if (!cachedOpeningEffect || cachedOpeningSource !== openingShader) {
    cachedOpeningSource = openingShader;
    cachedOpeningEffect = Skia.RuntimeEffect.Make(openingShader);
  }
  return cachedOpeningEffect;
}

export function useOpeningArtwork(
  slug: string,
  cardUrl: string | undefined,
  tokenId: string | undefined,
  enabled: boolean,
  onError: () => void,
  preloadCardUrls?: (string | undefined)[],
) {
  const effect = useMemo(
    () => (enabled ? getOpeningEffect() : null),
    [enabled],
  );
  const foil = usePackTexture(
    enabled ? Image.resolveAssetSource(getPackArtwork(slug))?.uri : undefined,
    onError,
  );
  useEffect(() => {
    if (!enabled || !preloadCardUrls?.length) return;
    preloadPackTextures(preloadCardUrls);
  }, [enabled, preloadCardUrls]);
  const [backEntry, setBackEntry] = useState<{
    tokenId: string;
    url?: string | null;
  }>();
  useEffect(() => {
    if (!enabled || !tokenId) return;
    const controller = new AbortController();
    void loadCardDetails(tokenId, controller.signal)
      .then(({ backImageUrl }) => {
        if (!controller.signal.aborted)
          setBackEntry({ tokenId, url: backImageUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) setBackEntry({ tokenId });
      });
    return () => controller.abort();
  }, [enabled, tokenId]);
  const backUrl =
    tokenId && backEntry?.tokenId === tokenId ? backEntry.url : undefined;
  // A failed or stalled optional texture settles on the printed back before playback.
  const selectPrintedBack = () => {
    if (tokenId) setBackEntry({ tokenId });
  };
  const back = usePackTexture(
    enabled ? (backUrl ?? undefined) : undefined,
    selectPrintedBack,
  );
  useEffect(() => {
    if (!enabled || !tokenId || !backUrl || back) return;
    const timer = setTimeout(() => setBackEntry({ tokenId }), 12_000);
    return () => clearTimeout(timer);
  }, [enabled, tokenId, backUrl, back]);
  const backReady =
    !tokenId || (backEntry?.tokenId === tokenId && (!backUrl || Boolean(back)));
  const prize = usePackTexture(enabled ? cardUrl : undefined, onError);
  return { effect, foil, prize, back, backReady };
}
