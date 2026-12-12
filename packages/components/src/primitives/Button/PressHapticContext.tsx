import { createContext, useContext } from 'react';

import type { ImpactFeedbackStyle } from '../Haptics';

// The buttons of a zone answer a press with this haptic (an amount keypad's
// quick amounts and primary button, as its keys tick). It plays as the press
// is handled, so a disabled or loading button stays still.
const ButtonPressHapticContext = createContext<ImpactFeedbackStyle | undefined>(
  undefined,
);

export const ButtonPressHapticProvider = ButtonPressHapticContext.Provider;

export function useButtonPressHaptic() {
  return useContext(ButtonPressHapticContext);
}
