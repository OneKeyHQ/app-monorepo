import { useSharedValue } from 'react-native-reanimated';

export const useKeyboardAnimation = () => {
  const height = useSharedValue(0);
  return { height };
};

export const useKeyboardTranslation = (_bottomInset: number) => 0;
