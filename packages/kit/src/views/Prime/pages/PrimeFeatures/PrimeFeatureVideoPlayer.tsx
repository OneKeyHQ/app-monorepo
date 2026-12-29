import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

import {
  PRIME_FEATURE_VIDEO_BUFFER_END_TOLERANCE_SECONDS as BUFFER_END_TOLERANCE_SECONDS,
  PRIME_FEATURE_VIDEO_END_PAUSE_MS,
} from './primeFeatureVideoTypes';

import type { IPrimeFeatureVideoPlayerProps } from './primeFeatureVideoTypes';

const videoStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  transform: 'scale(1.01)',
};

function isVideoFullyBuffered(video: HTMLVideoElement): boolean {
  const { duration, buffered } = video;
  if (!Number.isFinite(duration) || duration <= 0) {
    return false;
  }
  for (let i = 0; i < buffered.length; i += 1) {
    if (
      buffered.start(i) <= BUFFER_END_TOLERANCE_SECONDS &&
      buffered.end(i) >= duration - BUFFER_END_TOLERANCE_SECONDS
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Web, desktop and extension: the CDN allows no cross-origin reads from
 * file:// or extension origins, so the <video> buffers the file under the
 * poster and starts only once all of it is buffered. A truncated response
 * never gets there (browsers still fire `canplaythrough`), so the poster stays.
 */
export function PrimeFeatureVideoPlayer({
  uri,
  onReady,
  onFailed,
}: IPrimeFeatureVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacksRef = useRef({ onReady, onFailed });
  callbacksRef.current = { onReady, onFailed };

  // Owns the source: set after the listeners, dropped on cleanup.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return undefined;
    }
    // Aborted on unmount and on an error (final until the next mount).
    const listening = new AbortController();
    let isComplete = false;
    let isRevealed = false;
    let endTimer: ReturnType<typeof setTimeout> | undefined;
    const play = () => {
      void video.play().catch(() => undefined); // refused: poster stays
    };

    const checkComplete = () => {
      if (isComplete || !isVideoFullyBuffered(video)) {
        return;
      }
      isComplete = true;
      if (video.currentTime > 0) {
        video.currentTime = 0;
      }
      play();
    };
    const reveal = () => {
      // Not while the rewind to 0 after a hidden play is still seeking.
      if (isComplete && !isRevealed && !video.paused && !video.seeking) {
        isRevealed = true;
        callbacksRef.current.onReady();
      }
    };
    const handleSuspend = () => {
      checkComplete();
      // Browsers may stop buffering a paused video: play it hidden to go on.
      if (!isComplete && !video.error && video.paused) {
        play();
      }
    };
    const handleEnded = () => {
      if (!isComplete) {
        checkComplete(); // a hidden play can end before `progress` catches up
        return;
      }
      clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        video.currentTime = 0;
        play();
      }, PRIME_FEATURE_VIDEO_END_PAUSE_MS);
    };
    const handleError = () => {
      clearTimeout(endTimer);
      listening.abort();
      video.pause();
      callbacksRef.current.onFailed();
    };

    const listeners: [keyof HTMLMediaElementEventMap, () => void][] = [
      ['loadedmetadata', checkComplete],
      ['progress', checkComplete],
      ['canplaythrough', checkComplete],
      ['suspend', handleSuspend],
      ['playing', reveal],
      ['timeupdate', reveal],
      ['ended', handleEnded],
      ['error', handleError],
    ];
    listeners.forEach(([event, listener]) =>
      video.addEventListener(event, listener, { signal: listening.signal }),
    );
    video.muted = true;
    video.src = uri;

    return () => {
      clearTimeout(endTimer);
      listening.abort();
      video.pause(); // release the decoder, abort the download
      video.removeAttribute('src');
      video.load();
    };
  }, [uri]);

  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- decorative muted video
    <video ref={videoRef} muted playsInline preload="auto" style={videoStyle} />
  );
}
