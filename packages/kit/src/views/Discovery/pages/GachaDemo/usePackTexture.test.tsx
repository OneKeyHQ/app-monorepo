/** @jest-environment jsdom */
import { act, render, renderHook, waitFor } from '@testing-library/react';

import { useOpeningArtwork } from './useOpeningArtwork';
import {
  clearPackTextureCacheForTest,
  preloadPackTextures,
  usePackTexture,
} from './usePackTexture';

type IMockData = { uri?: string; dispose?: jest.Mock };
type IMockTexture = {
  width?: () => number;
  height?: () => number;
  dispose: jest.Mock;
};

const mockFromURI = jest.fn<Promise<IMockData>, [string]>();
const mockMakeImageFromEncoded = jest.fn<IMockTexture | null, [IMockData]>();

const mockCardDetails = jest.fn<Promise<{ backImageUrl?: string }>, []>();
jest.mock('./catalog', () => ({ loadCardDetails: () => mockCardDetails() }));
jest.mock('./PackArtwork', () => ({ getPackArtwork: () => 1 }));
jest.mock('react-native', () => ({
  Image: { resolveAssetSource: () => ({ uri: 'foil' }) },
}));

jest.mock('@shopify/react-native-skia', () => ({
  Skia: {
    RuntimeEffect: { Make: () => ({}) },
    Data: {
      fromURI: (uri: string) => mockFromURI(uri),
    },
    Image: {
      MakeImageFromEncoded: (data: IMockData) => mockMakeImageFromEncoded(data),
    },
  },
}));

function TextureProbe({
  uri,
  onTexture,
  onError,
}: {
  uri?: string;
  onTexture: (texture: unknown) => void;
  onError?: () => void;
}) {
  const texture = usePackTexture(uri, onError);
  onTexture(texture);
  return null;
}

describe('usePackTexture cache', () => {
  beforeEach(() => {
    clearPackTextureCacheForTest();
    mockFromURI.mockReset();
    mockMakeImageFromEncoded.mockReset();
  });

  it('deduplicates concurrent loads, disposes encoded data, and returns cached textures synchronously', async () => {
    const dataDispose = jest.fn();
    const texture = { width: () => 200, height: () => 300, dispose: jest.fn() };
    mockFromURI.mockResolvedValue({ dispose: dataDispose });
    mockMakeImageFromEncoded.mockReturnValue(texture);

    preloadPackTextures([
      'https://example.org/card-1.jpg',
      'https://example.org/card-1.jpg',
      undefined,
    ]);
    expect(mockFromURI).toHaveBeenCalledTimes(1);

    await waitFor(() =>
      expect(mockMakeImageFromEncoded).toHaveBeenCalledTimes(1),
    );
    expect(dataDispose).toHaveBeenCalledTimes(1);

    const observed: unknown[] = [];
    const view = render(
      <TextureProbe
        uri="https://example.org/card-1.jpg"
        onTexture={(item) => observed.push(item)}
      />,
    );
    // Cache hit is available on the very first synchronous render.
    expect(observed[0]).toBe(texture);
    expect(mockFromURI).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('evicts oldest idle textures beyond the LRU cap without disposing mounted textures', async () => {
    const textures = new Map<string, { dispose: jest.Mock }>();
    mockFromURI.mockImplementation(async (uri: string) => ({ uri }));
    mockMakeImageFromEncoded.mockImplementation(({ uri }: IMockData) => {
      const item = { dispose: jest.fn() };
      if (uri) textures.set(uri, item);
      return item;
    });

    // Pin texture-0 in a mounted component so it stays referenced.
    const pinnedView = render(
      <TextureProbe
        uri="https://example.org/card-0.jpg"
        onTexture={jest.fn()}
      />,
    );
    await waitFor(() =>
      expect(textures.has('https://example.org/card-0.jpg')).toBe(true),
    );

    // Preload 14 idle textures to exceed the 12-entry idle LRU cap.
    const idleUris = Array.from(
      { length: 14 },
      (_, idx) => `https://example.org/idle-${idx}.jpg`,
    );
    preloadPackTextures(idleUris);
    await waitFor(() =>
      expect(textures.has('https://example.org/idle-13.jpg')).toBe(true),
    );

    expect(
      textures.get('https://example.org/card-0.jpg')?.dispose,
    ).not.toHaveBeenCalled();
    expect(
      textures.get('https://example.org/idle-0.jpg')?.dispose,
    ).toHaveBeenCalledTimes(1);
    expect(
      textures.get('https://example.org/idle-1.jpg')?.dispose,
    ).toHaveBeenCalledTimes(1);
    expect(
      textures.get('https://example.org/idle-13.jpg')?.dispose,
    ).not.toHaveBeenCalled();
    pinnedView.unmount();
  });
});

describe('opening back readiness', () => {
  beforeEach(() => {
    clearPackTextureCacheForTest();
    mockCardDetails.mockReset();
    mockFromURI.mockReset();
    mockMakeImageFromEncoded.mockImplementation(() => ({ dispose: jest.fn() }));
  });

  it('waits for both the details response and the decoded reverse', async () => {
    let resolveDetails!: (value: { backImageUrl: string }) => void;
    let resolveBack!: (value: IMockData) => void;
    mockCardDetails.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDetails = resolve;
        }),
    );
    mockFromURI.mockImplementation(async (uri) =>
      uri === 'back'
        ? new Promise<IMockData>((resolve) => {
            resolveBack = resolve;
          })
        : { uri },
    );
    const { result } = renderHook(() =>
      useOpeningArtwork('pack', 'front', '1', true, jest.fn()),
    );
    await waitFor(() => expect(result.current.prize).toBeDefined());
    expect(result.current.backReady).toBe(false);
    await act(async () => resolveDetails({ backImageUrl: 'back' }));
    expect(result.current.backReady).toBe(false);
    await act(async () => resolveBack({ uri: 'back' }));
    expect(result.current.back).toBeDefined();
    expect(result.current.backReady).toBe(true);
  });

  it.each(['missing', 'request-error', 'decode-error'])(
    'settles on the printed reverse for %s',
    async (reason) => {
      if (reason === 'request-error')
        mockCardDetails.mockRejectedValue(new Error('offline'));
      else
        mockCardDetails.mockResolvedValue(
          reason === 'missing' ? {} : { backImageUrl: 'back' },
        );
      mockFromURI.mockImplementation(async (uri) => ({ uri }));
      mockMakeImageFromEncoded.mockImplementation(({ uri }) =>
        uri === 'back' ? null : { dispose: jest.fn() },
      );
      const fail = jest.fn();
      const { result } = renderHook(() =>
        useOpeningArtwork('pack', 'front', '1', true, fail),
      );
      await waitFor(() => expect(result.current.backReady).toBe(true));
      expect(result.current.back).toBeUndefined();
      expect(fail).not.toHaveBeenCalled();
    },
  );
});
