// Pause on the last frame before the video starts over.
export const PRIME_FEATURE_VIDEO_END_PAUSE_MS = 1000;

// Tolerance for container timestamps that end a few frames short.
export const PRIME_FEATURE_VIDEO_BUFFER_END_TOLERANCE_SECONDS = 0.1;

/**
 * Whether a native player has buffered its source through the end
 * (`playableDuration` is the buffered position, `seekableDuration` the length).
 */
export function isPlaybackFullyBuffered({
  playableDuration,
  seekableDuration,
}: {
  playableDuration?: number;
  seekableDuration?: number;
}): boolean {
  if (
    seekableDuration === undefined ||
    playableDuration === undefined ||
    !Number.isFinite(seekableDuration) ||
    !Number.isFinite(playableDuration) ||
    seekableDuration <= 0
  ) {
    return false;
  }
  return (
    playableDuration >=
    seekableDuration - PRIME_FEATURE_VIDEO_BUFFER_END_TOLERANCE_SECONDS
  );
}

export type IPrimeFeatureVideoPlayerProps = {
  uri: string;
  /** The fully downloaded video is showing frames; the poster can go. */
  onReady: () => void;
  /** The video cannot play; the poster must stay or come back. */
  onFailed: () => void;
};
