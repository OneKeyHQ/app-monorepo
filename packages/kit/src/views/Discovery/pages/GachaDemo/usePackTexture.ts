// cspell:ignore Skia
import { useEffect, useRef, useState } from 'react';

import { Skia } from '@shopify/react-native-skia';

import type { SkImage } from '@shopify/react-native-skia';

type ICacheEntry = {
  texture: SkImage;
  refs: number;
};

const MAX_IDLE_TEXTURES = 12;
const textureCache = new Map<string, ICacheEntry>();
const pendingLoads = new Map<string, Promise<SkImage | null>>();

function touchCacheEntry(uri: string, entry: ICacheEntry) {
  textureCache.delete(uri);
  textureCache.set(uri, entry);
}

function evictIdleTextures() {
  let idleCount = 0;
  for (const entry of textureCache.values()) {
    if (entry.refs === 0) idleCount += 1;
  }
  if (idleCount <= MAX_IDLE_TEXTURES) return;
  for (const [key, entry] of textureCache.entries()) {
    if (idleCount <= MAX_IDLE_TEXTURES) break;
    if (entry.refs === 0) {
      textureCache.delete(key);
      entry.texture.dispose?.();
      idleCount -= 1;
    }
  }
}

function loadPackTexture(uri: string): Promise<SkImage | null> {
  const cached = textureCache.get(uri);
  if (cached) {
    touchCacheEntry(uri, cached);
    return Promise.resolve(cached.texture);
  }
  const existing = pendingLoads.get(uri);
  if (existing) return existing;

  const request = Skia.Data.fromURI(uri)
    .then((data) => {
      try {
        const decoded = Skia.Image.MakeImageFromEncoded(data);
        if (!decoded) return null;
        const current = textureCache.get(uri);
        if (current) {
          decoded.dispose?.();
          touchCacheEntry(uri, current);
          return current.texture;
        }
        textureCache.set(uri, { texture: decoded, refs: 0 });
        evictIdleTextures();
        return decoded;
      } finally {
        (data as { dispose?: () => void } | null)?.dispose?.();
      }
    })
    .catch(() => null)
    .finally(() => {
      pendingLoads.delete(uri);
    });

  pendingLoads.set(uri, request);
  return request;
}

export function preloadPackTextures(uris: (string | undefined)[]) {
  const unique = new Set(uris.filter((uri): uri is string => Boolean(uri)));
  for (const uri of unique) {
    void loadPackTexture(uri);
  }
}

export function clearPackTextureCacheForTest() {
  for (const entry of textureCache.values()) {
    entry.texture.dispose?.();
  }
  textureCache.clear();
  pendingLoads.clear();
}

export function usePackTexture(uri: string | undefined, onError?: () => void) {
  const cachedTexture = uri ? textureCache.get(uri)?.texture : undefined;
  const [loaded, setLoaded] = useState<{ source: string; texture: SkImage }>();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const texture = !uri
    ? undefined
    : (cachedTexture ?? (loaded?.source === uri ? loaded.texture : undefined));
  const renderedTextureRef = useRef(texture);
  renderedTextureRef.current = texture;

  useEffect(() => {
    if (!uri) return;
    let active = true;
    let retainedEntry: ICacheEntry | undefined;

    const retain = (entry: ICacheEntry) => {
      entry.refs += 1;
      retainedEntry = entry;
      touchCacheEntry(uri, entry);
      if (renderedTextureRef.current !== entry.texture) {
        setLoaded((prev) =>
          prev?.source === uri && prev.texture === entry.texture
            ? prev
            : { source: uri, texture: entry.texture },
        );
      }
    };

    const existing = textureCache.get(uri);
    if (existing) {
      retain(existing);
    } else {
      void loadPackTexture(uri).then((decoded) => {
        if (!active) return;
        const entry = textureCache.get(uri);
        if (decoded && entry) {
          retain(entry);
        } else {
          onErrorRef.current?.();
        }
      });
    }

    return () => {
      active = false;
      if (retainedEntry) {
        retainedEntry.refs = Math.max(0, retainedEntry.refs - 1);
        evictIdleTextures();
      }
    };
  }, [uri]);

  return texture;
}
