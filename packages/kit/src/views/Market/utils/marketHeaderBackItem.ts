import type { NativeStackHeaderItem } from '@react-navigation/native-stack';

// The system back button's looks with our own press. A native bar item rather
// than a React view, so UIKit does not expose that view's frame on a pop.
export function buildMarketHeaderBackItem({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}): NativeStackHeaderItem {
  return {
    type: 'button',
    label,
    accessibilityLabel: label,
    icon: { type: 'sfSymbol', name: 'chevron.backward' },
    identifier: 'market-detail-back',
    onPress,
  };
}
