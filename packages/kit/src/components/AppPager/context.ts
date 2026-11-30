import { createContext, useContext } from 'react';

import type { SharedValue } from 'react-native-reanimated';

export const AppPagerContext = createContext<{
  focusedName: string;
  scrollToTop: () => void;
}>({ focusedName: '', scrollToTop: () => {} });

export const AppPagerPageContext = createContext<{
  key: string;
  name: string;
  isFocused: boolean;
  scrollY?: SharedValue<number>;
}>({
  key: '',
  name: '',
  isFocused: true,
});
export const useAppPager = () => useContext(AppPagerContext);
