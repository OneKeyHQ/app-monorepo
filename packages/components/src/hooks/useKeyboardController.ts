import { useSharedValue } from 'react-native-reanimated';

export const useReanimatedKeyboardAnimation = () => {
  const height = useSharedValue(0);
  const progress = useSharedValue(0);
  return {
    height,
    progress,
  };
};

// No keyboard of its own to follow on web and desktop; see the native file.
type IKeyboardMoveHandler = (event: {
  height: number;
  progress: number;
}) => void;
export const useKeyboardHandler = (
  _handler: {
    onStart?: IKeyboardMoveHandler;
    onMove?: IKeyboardMoveHandler;
    onInteractive?: IKeyboardMoveHandler;
    onEnd?: IKeyboardMoveHandler;
  },
  _deps?: unknown[],
) => {};

export const useKeyboardState = () => {
  return {
    isVisible: false,
  };
};

// Web and desktop have no soft-input window mode; see the native file.
export function suspendAndroidSoftInputPan(): void {}

export function restoreAndroidSoftInputMode(): void {}
