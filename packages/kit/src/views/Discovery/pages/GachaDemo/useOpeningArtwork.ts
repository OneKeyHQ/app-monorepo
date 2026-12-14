// cspell:ignore Skia
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { Image } from 'react-native';

import { loadCardDetails, peekCardDetails } from './catalog';
import { openingShader } from './openingShader';
import { getPackArtwork } from './PackArtwork';
import { useRenaissNetwork } from './renaissNetwork';
import { preloadPackTextures, usePackTexture } from './usePackTexture';

import type { IDemoDraw } from './catalog';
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

export function warmOpeningStage(slug: string) {
  getOpeningEffect();
  const uri = Image.resolveAssetSource(getPackArtwork(slug))?.uri;
  if (uri) preloadPackTextures([uri]);
}

export function useOpeningArtwork(
  slug: string,
  cardUrl: string | undefined,
  tokenId: string | undefined,
  enabled: boolean,
  onError: () => void,
  cards?: readonly Pick<IDemoDraw['card'], 'tokenId' | 'frontImageUrl'>[],
  index = 0,
) {
  const network = useRenaissNetwork();
  const effect = useMemo(
    () => (enabled ? getOpeningEffect() : null),
    [enabled],
  );
  const foilUri = useMemo(
    () =>
      enabled ? Image.resolveAssetSource(getPackArtwork(slug))?.uri : undefined,
    [enabled, slug],
  );
  const foil = usePackTexture(foilUri, onError);
  const cachedDetails = useMemo(
    () => (enabled && tokenId ? peekCardDetails(tokenId, network) : undefined),
    [enabled, tokenId, network],
  );
  const [backEntry, setBackEntry] = useState<{
    tokenId: string;
    backImageUrl?: string | null;
  }>();
  useEffect(() => {
    if (!enabled || !tokenId || cachedDetails) return;
    const controller = new AbortController();
    void loadCardDetails(tokenId, controller.signal, network)
      .then(({ backImageUrl }) => {
        if (!controller.signal.aborted) {
          // A late response must not replace the printed back during the reveal.
          setBackEntry((previous) =>
            previous?.tokenId === tokenId && previous.backImageUrl === undefined
              ? previous
              : { tokenId, backImageUrl },
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setBackEntry({ tokenId });
      });
    return () => controller.abort();
  }, [cachedDetails, enabled, tokenId, network]);
  const backDetails =
    backEntry && backEntry.tokenId === tokenId ? backEntry : cachedDetails;
  const backUrl = backDetails?.backImageUrl;
  // A failed or stalled optional texture settles on the printed back before playback.
  const selectPrintedBack = useCallback(() => {
    if (tokenId) setBackEntry({ tokenId });
  }, [tokenId]);
  const back = usePackTexture(
    enabled ? (backUrl ?? undefined) : undefined,
    selectPrintedBack,
  );
  const backReady =
    !tokenId || (Boolean(backDetails) && (!backUrl || Boolean(back)));
  const prize = usePackTexture(enabled ? cardUrl : undefined, onError);
  useEffect(() => {
    if (!enabled || backReady) return;
    // One budget covers both the details request and the optional reverse texture.
    const timer = setTimeout(selectPrintedBack, 2000);
    return () => clearTimeout(timer);
  }, [enabled, backReady, selectPrintedBack]);

  useEffect(() => {
    if (!enabled || !cards || !prize || !backReady) return;
    const controller = new AbortController();
    [cards[index + 1], cards[index - 1]].forEach((neighbor) => {
      if (!neighbor) return;
      preloadPackTextures([neighbor.frontImageUrl]);
      void loadCardDetails(neighbor.tokenId, controller.signal, network)
        .then(({ backImageUrl }) => {
          if (!controller.signal.aborted && backImageUrl)
            preloadPackTextures([backImageUrl]);
        })
        .catch(() => {
          // A failed prefetch is retried when that card becomes active.
        });
    });
    return () => controller.abort();
  }, [enabled, cards, index, prize, backReady, network]);
  return useMemo(
    () => ({ effect, foil, prize, back, backReady, cardUrl, backUrl }),
    [effect, foil, prize, back, backReady, cardUrl, backUrl],
  );
}
