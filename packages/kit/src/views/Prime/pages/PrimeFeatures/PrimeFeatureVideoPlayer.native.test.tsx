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

  it('mounts no player until the whole file is downloaded', async () => {
    const { onReady } = renderPlayer();
    expect(mockVideo.props).toBeUndefined();
    await flushDownload();
    expect(mockVideo.props?.source).toEqual({ uri: LOCAL });
    expect(onReady).not.toHaveBeenCalled();
  });

  it('keeps the poster when the download fails', async () => {
    mockCache.download.mockRejectedValue(new Error('offline'));
    const { onReady, onFailed } = renderPlayer();
    await flushDownload();
    expect(mockVideo.props).toBeUndefined();
    expect(onReady).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('iOS: plays the local file and reveals on its first frame', async () => {
    mockCache.getDownloadedUri.mockReturnValue(LOCAL);
    const { onReady } = renderPlayer();
    expect(mockVideo.props?.paused).toBe(false);
    expect(mockVideo.props?.onProgress).toBeUndefined();
    act(() => mockVideo.props?.onReadyForDisplay?.());
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('Android: waits paused until the stream is buffered and ready to show', async () => {
    mockPlatform.isNativeAndroid = true;
    const { onReady } = renderPlayer();
    await flushDownload();
    const props = () => mockVideo.props as IVideoProps;
    const progress = (playableDuration: number) =>
      act(() =>
        props().onProgress?.({
          currentTime: 0,
          playableDuration,
          seekableDuration: 14.33,
        }),
      );
    expect(props().source.uri).toBe(REMOTE);
    expect(props().source.bufferConfig).toBeDefined();
    expect(props().paused).toBe(true);

    // Ready to show, but the stream may still stall.
    act(() => props().onReadyForDisplay?.());
    progress(6);
    expect(onReady).not.toHaveBeenCalled();
    expect(mockResume).not.toHaveBeenCalled();

    progress(14.33);
    expect(onReady).toHaveBeenCalledTimes(1);
    // Starts from the first frame: no seek.
    expect(mockResume).toHaveBeenCalledTimes(1);
    expect(mockSeek).not.toHaveBeenCalled();
    progress(14.33);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('Android: a fully buffered stream waits for a displayable frame', async () => {
    mockPlatform.isNativeAndroid = true;
    const { onReady } = renderPlayer();
    await flushDownload();
    act(() =>
      mockVideo.props?.onProgress?.({
        currentTime: 0,
        playableDuration: 14.33,
        seekableDuration: 14.33,
      }),
    );
    expect(onReady).not.toHaveBeenCalled();
    act(() => mockVideo.props?.onReadyForDisplay?.());
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('ignores readiness events queued behind an error', async () => {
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
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('drops a file that fails to play and keeps the poster', async () => {
    mockCache.getDownloadedUri.mockReturnValue(LOCAL);
    const { onFailed, view } = renderPlayer();
    act(() => mockVideo.props?.onError?.());
    expect(mockCache.forget).toHaveBeenCalledWith(REMOTE);
    expect(onFailed).toHaveBeenCalledTimes(1);
    delete mockVideo.props;
    view.rerender(
      <PrimeFeatureVideoPlayer
        uri={REMOTE}
        onReady={jest.fn()}
        onFailed={onFailed}
      />,
    );
    expect(mockVideo.props).toBeUndefined();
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
