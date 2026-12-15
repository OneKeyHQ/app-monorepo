import type { NativeStackHeaderItem } from '@react-navigation/native-stack';

// The system back button's looks with our own press. A native bar item rather
// than a React view, so UIKit does not expose that view's frame on a pop.
export function buildMarketHeaderBackItem({
  label,
  isClose,
  onPress,
}: {
  label: string;
  // Closes a page beside its list instead of going back to it.
  isClose?: boolean;
  onPress: () => void;
}): NativeStackHeaderItem {
  return {
    type: 'button',
    label,
    accessibilityLabel: label,
    icon: { type: 'sfSymbol', name: isClose ? 'xmark' : 'chevron.backward' },
    identifier: 'market-detail-back',
    onPress,
  };
}
