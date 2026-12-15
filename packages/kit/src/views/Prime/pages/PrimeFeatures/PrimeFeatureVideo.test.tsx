/** @jest-environment jsdom */

import { act, cleanup, render, screen } from '@testing-library/react';

import { PrimeFeatureVideo } from './PrimeFeatureVideo';
import { isVideoFullyBuffered } from './PrimeFeatureVideoPlayer';
import { isPlaybackFullyBuffered } from './primeFeatureVideoTypes';

import type { PrimeFeatureVideoPlayer } from './PrimeFeatureVideoPlayer';
import type { IPrimeFeatureVideoPlayerProps } from './primeFeatureVideoTypes';

const mockPlayers: IPrimeFeatureVideoPlayerProps[] = [];
const mockPoster: { opacity?: { value: number } | number } = {};
function posterOpacity() {
  const { opacity } = mockPoster;
  return typeof opacity === 'number' ? opacity : opacity?.value;
}

jest.mock('react-native', () => {
  class Value {
    value: number;

    constructor(value: number) {
      this.value = value;
    }

    setValue(value: number) {
      this.value = value;
    }

    stopAnimation() {
      return undefined;
    }
  }
  return {
    StyleSheet: { create: <T,>(styles: T) => styles },
    Animated: {
      Value,
      timing: (value: Value, { toValue }: { toValue: number }) => ({
        start: () => value.setValue(toValue),
      }),
      Image: ({ style }: { style: [unknown, { opacity: Value | number }] }) => {
        mockPoster.opacity = style[1].opacity;
        return null;
      },
    },
  };
});

jest.mock('./PrimeFeatureVideoPlayer', () => {
  const actual = jest.requireActual<typeof import('./PrimeFeatureVideoPlayer')>(
    './PrimeFeatureVideoPlayer',
  );
  return {
    ...actual,
    // The state machine tests swap the platform player for a stub; the player
    // tests below use `actual` directly.
    PrimeFeatureVideoPlayer: (props: IPrimeFeatureVideoPlayerProps) => {
      mockPlayers.push(props);
      return <span data-testid="player" />;
    },
    actualPlayer: actual.PrimeFeatureVideoPlayer,
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeAndroid: false },
}));

const SOURCE = { uri: 'https://cdn.example/prime-feature-a.mp4' };
const POSTER = { uri: 'https://cdn.example/prime-feature-a.png' };

function renderVideo(isActive: boolean) {
  const element = (active: boolean) => (
    <PrimeFeatureVideo
      source={SOURCE}
      posterSource={POSTER}
      isActive={active}
    />
  );
  const view = render(element(isActive));
  return { rerender: (active: boolean) => view.rerender(element(active)) };
}

function lastPlayer() {
  const player = mockPlayers.at(-1);
  expect(player).toBeDefined();
  return player as IPrimeFeatureVideoPlayerProps;
}

describe('PrimeFeatureVideo', () => {
  beforeEach(() => {
    mockPlayers.length = 0;
  });

  it('mounts no player while the page is not active', () => {
    renderVideo(false);
    expect(screen.queryByTestId('player')).toBeNull();
  });

  it('keeps the poster until the player is ready, and on failure', () => {
    const { rerender } = renderVideo(true);
    expect(posterOpacity()).toBe(1);
    act(() => lastPlayer().onReady());
    expect(posterOpacity()).toBe(0);
    act(() => lastPlayer().onFailed());
    expect(posterOpacity()).toBe(1);

    act(() => lastPlayer().onReady());
    rerender(false);
    expect(posterOpacity()).toBe(1);
    // Coming back starts from the poster again.
    rerender(true);
    expect(posterOpacity()).toBe(1);
  });

  it('mounts the player only while the page is active', () => {
    const { rerender } = renderVideo(true);
    expect(screen.getByTestId('player')).toBeTruthy();
    expect(lastPlayer().uri).toBe(SOURCE.uri);
    rerender(false);
    expect(screen.queryByTestId('player')).toBeNull();
    rerender(true);
    expect(screen.getByTestId('player')).toBeTruthy();
  });
});

type IMediaState = {
  duration: number;
  buffered: [number, number][];
  paused: boolean;
  readyState: number;
  error: MediaError | null;
};

function stubMedia(video: HTMLVideoElement, state: IMediaState) {
  Object.defineProperties(video, {
    duration: { get: () => state.duration, configurable: true },
    buffered: {
      get: () => ({
        length: state.buffered.length,
        start: (i: number) => state.buffered[i][0],
        end: (i: number) => state.buffered[i][1],
      }),
      configurable: true,
    },
    paused: { get: () => state.paused, configurable: true },
    readyState: { get: () => state.readyState, configurable: true },
    error: { get: () => state.error, configurable: true },
  });
}

describe('PrimeFeatureVideoPlayer (web)', () => {
  const { actualPlayer: Player } = jest.requireMock<{
    actualPlayer: typeof PrimeFeatureVideoPlayer;
  }>('./PrimeFeatureVideoPlayer');
  let play: jest.SpyInstance;

  beforeEach(() => {
    play = jest
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    jest
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
    jest
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    // Unmount while the media stubs are still in place.
    cleanup();
    jest.restoreAllMocks();
  });

  function renderPlayer() {
    const onReady = jest.fn();
    const onFailed = jest.fn();
    const view = render(
      <Player uri={SOURCE.uri} onReady={onReady} onFailed={onFailed} />,
    );
    const video = view.container.querySelector('video') as HTMLVideoElement;
    const state: IMediaState = {
      duration: Number.NaN,
      buffered: [],
      paused: true,
      readyState: 0,
      error: null,
    };
    stubMedia(video, state);
    const fire = (event: string) =>
      act(() => {
        video.dispatchEvent(new Event(event));
      });
    return { onReady, onFailed, view, video, state, fire };
  }

  it('plays and reveals only after the whole file is buffered', () => {
    const { onReady, state, fire } = renderPlayer();
    state.duration = 14.33;
    state.buffered = [[0, 6]];
    state.readyState = 4;
    fire('progress');
    fire('canplaythrough');
    expect(play).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();

    state.buffered = [[0, 14.33]];
    fire('progress');
    expect(play).toHaveBeenCalledTimes(1);
    state.paused = false;
    fire('playing');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  // A response cut short still fires canplaythrough in Chromium.
  it('keeps the poster for a truncated file', () => {
    const { onReady, state, fire } = renderPlayer();
    state.duration = 14.33;
    state.buffered = [[0, 4.78]];
    state.readyState = 4;
    fire('loadedmetadata');
    fire('canplaythrough');
    expect(play).not.toHaveBeenCalled();
    fire('suspend');
    // Played under the poster at most; never revealed.
    state.paused = false;
    fire('playing');
    fire('timeupdate');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('reveals a pre-played video that reaches the end once complete', () => {
    const { onReady, state, fire } = renderPlayer();
    state.duration = 10;
    state.buffered = [[0, 6]];
    state.readyState = 2;
    fire('suspend');
    expect(play).toHaveBeenCalledTimes(1);
    state.buffered = [[0, 10]];
    fire('ended');
    expect(play).toHaveBeenCalledTimes(2);
    state.paused = false;
    fire('playing');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('reports a network error', () => {
    const { onReady, onFailed, fire } = renderPlayer();
    fire('error');
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('keeps the poster after an error even if playback carries on', () => {
    const { onReady, onFailed, state, fire } = renderPlayer();
    state.duration = 10;
    state.buffered = [[0, 10]];
    state.readyState = 4;
    fire('progress');
    state.paused = false;
    fire('playing');
    expect(onReady).toHaveBeenCalledTimes(1);

    fire('error');
    expect(onFailed).toHaveBeenCalledTimes(1);
    // A late timeupdate from the failed element must not hide the poster.
    fire('timeupdate');
    fire('playing');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('keeps a paused video loading when the browser suspends it early', () => {
    const { onReady, state, fire } = renderPlayer();
    state.duration = 14.33;
    state.buffered = [[0, 2]];
    state.readyState = 2;
    fire('suspend');
    // Played under the poster to keep buffering, not revealed.
    expect(play).toHaveBeenCalledTimes(1);
    state.paused = false;
    fire('playing');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('drops the source when unmounted', () => {
    const { view, video } = renderPlayer();
    expect(video.getAttribute('src')).toBe(SOURCE.uri);
    view.unmount();
    expect(video.getAttribute('src')).toBeNull();
  });

  it('detects a fully buffered video', () => {
    const video = document.createElement('video');
    const state: IMediaState = {
      duration: 10,
      buffered: [[0, 9.95]],
      paused: true,
      readyState: 4,
      error: null,
    };
    stubMedia(video, state);
    expect(isVideoFullyBuffered(video)).toBe(true);
    state.buffered = [
      [0, 4],
      [5, 10],
    ];
    expect(isVideoFullyBuffered(video)).toBe(false);
    state.duration = Number.POSITIVE_INFINITY;
    expect(isVideoFullyBuffered(video)).toBe(false);
  });
});

describe('isPlaybackFullyBuffered (Android stream)', () => {
  it('waits until the player has buffered to the end', () => {
    expect(isPlaybackFullyBuffered({})).toBe(false);
    expect(
      isPlaybackFullyBuffered({
        playableDuration: 3,
        seekableDuration: Number.NaN,
      }),
    ).toBe(false);
    expect(
      isPlaybackFullyBuffered({ playableDuration: 6, seekableDuration: 14.33 }),
    ).toBe(false);
    expect(
      isPlaybackFullyBuffered({
        playableDuration: 14.3,
        seekableDuration: 14.33,
      }),
    ).toBe(true);
  });
});
