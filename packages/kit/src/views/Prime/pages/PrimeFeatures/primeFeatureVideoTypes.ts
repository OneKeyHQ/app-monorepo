// Pause on the last frame before the video starts over.
export const PRIME_FEATURE_VIDEO_END_PAUSE_MS = 1000;

export type IPrimeFeatureVideoPlayerProps = {
  uri: string;
  /** The fully downloaded video is showing frames; the poster can go. */
  onReady: () => void;
  /** The video cannot play; the poster must stay or come back. */
  onFailed: () => void;
};
