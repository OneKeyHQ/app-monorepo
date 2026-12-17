import { StyleSheet } from 'react-native';

// Pause on the last frame before the video starts over.
export const PRIME_FEATURE_VIDEO_END_PAUSE_MS = 1000;
// Tolerance for container timestamps that end a few frames short.
export const PRIME_FEATURE_VIDEO_BUFFER_END_TOLERANCE_SECONDS = 0.1;

export const PRIME_FEATURE_VIDEO_FILL_STYLE = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.01 }],
  },
}).fill;

/** A native player has buffered its source to the end. */
export function isPlaybackFullyBuffered({
  playableDuration = 0,
  seekableDuration = 0,
}: {
  playableDuration?: number;
  seekableDuration?: number;
}): boolean {
  return (
    seekableDuration > 0 &&
    playableDuration >=
      seekableDuration - PRIME_FEATURE_VIDEO_BUFFER_END_TOLERANCE_SECONDS
  );
}

export type IPrimeFeatureVideoPlayerProps = {
  uri: string;
  /** The complete video is showing frames; the poster can go. */
  onReady: () => void;
  /** The video cannot play; the poster stays. */
  onFailed: () => void;
};
