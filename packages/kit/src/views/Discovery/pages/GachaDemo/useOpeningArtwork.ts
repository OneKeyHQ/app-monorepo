// cspell:ignore Skia
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { Image } from 'react-native';

import { loadCardDetails, peekCardDetails } from './catalog';
import { openingShader } from './openingShader';
import { getPackArtwork } from './PackArtwork';
import { useRenaissNetwork } from './renaissNetwork';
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
  preloadCardUrls?: (string | undefined)[],
  preloadTokenIds?: string[],
) {
  const network = useRenaissNetwork();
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
  useEffect(() => {
    if (!enabled || !preloadTokenIds?.length) return;
    const controller = new AbortController();
    for (const id of preloadTokenIds) {
      if (id && id !== tokenId) {
        const cached = peekCardDetails?.(id, network);
        if (cached) {
          if (cached.backImageUrl) preloadPackTextures([cached.backImageUrl]);
        } else {
          void loadCardDetails(id, controller.signal, network)
            .then(({ backImageUrl }) => {
              if (!controller.signal.aborted && backImageUrl) {
                preloadPackTextures([backImageUrl]);
              }
            })
            .catch(() => {
              // Optional reverse prefetch; foreground card loads on demand if needed.
            });
        }
      }
    }
    return () => controller.abort();
  }, [enabled, preloadTokenIds, tokenId, network]);

  const cachedDetails =
    enabled && tokenId ? peekCardDetails?.(tokenId, network) : undefined;
  const [backEntry, setBackEntry] = useState<{
    tokenId: string;
    url?: string | null;
  }>();
  useEffect(() => {
    if (!enabled || !tokenId || cachedDetails) return;
    const controller = new AbortController();
    void loadCardDetails(tokenId, controller.signal, network)
      .then(({ backImageUrl }) => {
        if (!controller.signal.aborted)
          setBackEntry({ tokenId, url: backImageUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) setBackEntry({ tokenId });
      });
    return () => controller.abort();
  }, [cachedDetails, enabled, tokenId, network]);
  const hasBackOverride = Boolean(tokenId) && backEntry?.tokenId === tokenId;
  const hasBackRecord = hasBackOverride || Boolean(cachedDetails);
  let backUrl: string | null | undefined;
  if (hasBackOverride) backUrl = backEntry?.url;
  else if (cachedDetails) backUrl = cachedDetails.backImageUrl;
  // A failed or stalled optional texture settles on the printed back before playback.
  const selectPrintedBack = useCallback(() => {
    if (tokenId) setBackEntry({ tokenId });
  }, [tokenId]);
  const back = usePackTexture(
    enabled ? (backUrl ?? undefined) : undefined,
    selectPrintedBack,
  );
  useEffect(() => {
    if (!enabled || !tokenId || !backUrl || back) return;
    const timer = setTimeout(() => setBackEntry({ tokenId }), 2000);
    return () => clearTimeout(timer);
  }, [enabled, tokenId, backUrl, back]);
  const backReady = !tokenId || (hasBackRecord && (!backUrl || Boolean(back)));
  const prize = usePackTexture(enabled ? cardUrl : undefined, onError);
  return { effect, foil, prize, back, backReady, cardUrl, backUrl };
}
