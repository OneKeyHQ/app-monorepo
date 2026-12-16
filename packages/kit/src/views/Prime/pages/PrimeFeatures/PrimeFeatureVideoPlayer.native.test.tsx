/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { PrimeFeatureVideoPlayer } from './PrimeFeatureVideoPlayer.native';

type IVideoProps = {
  source: { uri: string; bufferConfig?: unknown };
  paused?: boolean;
  onReadyForDisplay?: () => void;
  onProgress?: (data: {
    currentTime: number;
    playableDuration?: number;
    seekableDuration?: number;
  }) => void;
  onError?: () => void;
  onEnd?: () => void;
};

const mockVideo: { props?: IVideoProps } = {};
const mockSeek = jest.fn();
const mockResume = jest.fn();
const mockPlatform = { isNativeAndroid: false };
const mockCache = {
  getDownloadedUri: jest.fn<string | undefined, [string]>(),
  download: jest.fn<Promise<string>, [string]>(),
  forget: jest.fn<void, [string]>(),
};

jest.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Video = React.forwardRef(
    (props: IVideoProps, ref: React.Ref<unknown>): ReactNode => {
      React.useImperativeHandle(ref, () => ({
        seek: mockSeek,
        resume: mockResume,
      }));
      mockVideo.props = props;
      return null;
    },
  );
  Video.displayName = 'MockVideo';
  return { EVideoResizeMode: { COVER: 'cover' }, Video };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeAndroid() {
      return mockPlatform.isNativeAndroid;
    },
  },
}));

jest.mock('./primeFeatureVideoCache', () => ({
  primeFeatureVideoCache: {
    getDownloadedUri: (uri: string) => mockCache.getDownloadedUri(uri),
    download: (uri: string) => mockCache.download(uri),
    forget: (uri: string) => mockCache.forget(uri),
  },
}));

const REMOTE = 'https://cdn.example/media/prime-feature-a.mp4';
const LOCAL = 'file:///cache/prime-feature-videos/prime-feature-a.mp4';

function renderPlayer() {
  const onReady = jest.fn();
  const onFailed = jest.fn();
  const view = render(
    <PrimeFeatureVideoPlayer
      uri={REMOTE}
      onReady={onReady}
      onFailed={onFailed}
    />,
  );
  return { onReady, onFailed, view };
}

async function flushDownload() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('PrimeFeatureVideoPlayer (native)', () => {
  beforeEach(() => {
    delete mockVideo.props;
    mockPlatform.isNativeAndroid = false;
    mockCache.getDownloadedUri.mockReturnValue(undefined);
    mockCache.download.mockResolvedValue(LOCAL);
    mockSeek.mockClear();
    mockResume.mockClear();
    mockCache.forget.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const progress = (playableDuration: number) =>
    act(() =>
      mockVideo.props?.onProgress?.({
        currentTime: 0,
        playableDuration,
        seekableDuration: 14.33,
      }),
    );
  const displayReady = () => act(() => mockVideo.props?.onReadyForDisplay?.());

  it('mounts no player until the whole file is downloaded', async () => {
    mockCache.download.mockRejectedValueOnce(new Error('offline'));
    renderPlayer();
    await flushDownload();
    expect(mockVideo.props).toBeUndefined(); // offline: poster stays

    renderPlayer();
    expect(mockVideo.props).toBeUndefined();
    await flushDownload();
    expect(mockVideo.props?.source).toEqual({ uri: LOCAL });
  });

  it('iOS: plays the local file and reveals on its first frame', () => {
    mockCache.getDownloadedUri.mockReturnValue(LOCAL);
    const { onReady } = renderPlayer();
    expect(mockVideo.props?.paused).toBe(false);
    expect(mockVideo.props?.onProgress).toBeUndefined();
    displayReady();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('Android: streams paused until buffered to the end and displayable', async () => {
    mockPlatform.isNativeAndroid = true;
    const { onReady } = renderPlayer();
    await flushDownload();
    expect(mockVideo.props?.source.uri).toBe(REMOTE);
    expect(mockVideo.props?.source.bufferConfig).toBeDefined();
    expect(mockVideo.props?.paused).toBe(true);
    displayReady();
    progress(6); // may still stall
    expect(onReady).not.toHaveBeenCalled();
    progress(14.33);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(mockResume).toHaveBeenCalledTimes(1); // from the first frame
    expect(mockSeek).not.toHaveBeenCalled();

    // The other order: buffered first, then a displayable frame.
    const second = renderPlayer();
    await flushDownload();
    progress(14.33);
    expect(second.onReady).not.toHaveBeenCalled();
    displayReady();
    expect(second.onReady).toHaveBeenCalledTimes(1);
  });

  it('keeps the poster after an error; queued readiness cannot reveal', async () => {
    mockPlatform.isNativeAndroid = true;
    const { onReady, onFailed } = renderPlayer();
    await flushDownload();
    const props = mockVideo.props as IVideoProps;
    act(() => {
      props.onError?.();
      props.onReadyForDisplay?.();
      props.onProgress?.({
        currentTime: 0,
        playableDuration: 14.33,
        seekableDuration: 14.33,
      });
    });
    // The stream failed, not the verified local copy.
    expect(mockCache.forget).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('iOS: drops a local file that fails to play', () => {
    mockCache.getDownloadedUri.mockReturnValue(LOCAL);
    const { onFailed } = renderPlayer();
    act(() => (mockVideo.props as IVideoProps).onError?.());
    expect(mockCache.forget).toHaveBeenCalledWith(REMOTE);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('starts over after a pause on the last frame, and not after unmount', () => {
    jest.useFakeTimers();
    mockCache.getDownloadedUri.mockReturnValue(LOCAL);
    const { view } = renderPlayer();
    act(() => mockVideo.props?.onEnd?.());
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockSeek).toHaveBeenCalledWith(0);
    expect(mockResume).toHaveBeenCalledTimes(1);
    act(() => mockVideo.props?.onEnd?.());
    view.unmount();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockResume).toHaveBeenCalledTimes(1);
  });
});
