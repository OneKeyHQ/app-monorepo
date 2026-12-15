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

export function isVideoFullyBuffered(video: HTMLVideoElement): boolean {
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
 * Web, desktop and extension: the CDN does not allow cross-origin reads from
 * the desktop (file://) or extension origins, so the file cannot be fetched
 * into a blob. The <video> element buffers it instead, under the poster, and
 * starts only once the whole file is buffered. A truncated or interrupted
 * response never buffers to the end (browsers still fire `canplaythrough` for
 * it), so it keeps the poster.
 */
export function PrimeFeatureVideoPlayer({
  uri,
  onReady,
  onFailed,
}: IPrimeFeatureVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacksRef = useRef({ onReady, onFailed });
  callbacksRef.current = { onReady, onFailed };

  // The effect owns the element's source: it sets it after the listeners are
  // attached and drops it on cleanup to stop the download right away.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return undefined;
    }
    let isComplete = false;
    let isRevealed = false;
    // An error is final until the page mounts the player again.
    let hasFailed = false;
    let endTimer: ReturnType<typeof setTimeout> | undefined;
    const play = () => {
      void video.play().catch(() => {
        // Autoplay can be refused; the poster stays.
      });
    };

    const checkComplete = () => {
      if (hasFailed || isComplete || !isVideoFullyBuffered(video)) {
        return;
      }
      isComplete = true;
      if (video.currentTime > 0) {
        video.currentTime = 0;
      }
      play();
    };
    const reveal = () => {
      if (
        !hasFailed &&
        !video.error &&
        isComplete &&
        !isRevealed &&
        !video.paused
      ) {
        isRevealed = true;
        callbacksRef.current.onReady();
      }
    };
    const handleSuspend = () => {
      checkComplete();
      // Some browsers stop buffering a paused video early. Play it muted under
      // the poster to keep it loading; it is revealed only once complete.
      if (!hasFailed && !isComplete && !video.error && video.paused) {
        play();
      }
    };
    const handleEnded = () => {
      if (hasFailed) {
        return;
      }
      if (!isComplete) {
        // A hidden pre-play can reach the end before `progress` reports the
        // last range; starting over from here reveals it.
        checkComplete();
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
      hasFailed = true;
      isRevealed = false;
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
      video.addEventListener(event, listener),
    );
    video.muted = true;
    video.src = uri;

    return () => {
      clearTimeout(endTimer);
      listeners.forEach(([event, listener]) =>
        video.removeEventListener(event, listener),
      );
      // Release the decoder and abort the download right away.
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [uri]);

  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- decorative muted video
    <video ref={videoRef} muted playsInline preload="auto" style={videoStyle} />
  );
}
