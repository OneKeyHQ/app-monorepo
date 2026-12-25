import { useEffect, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';

// Follows the live item while the screen is blurred or preloaded, and holds the
// one it had at focus time for the rest of the visit. The same id still follows,
// because the server translates one item per locale.
export function useFocusFrozenValue<T extends { id: string }>(
  liveValue: T | undefined,
): T | undefined {
  const isFocused = useIsFocused();
  const [visitValue, setVisitValue] = useState(liveValue);
  const isFollowing = !isFocused || visitValue?.id === liveValue?.id;

  useEffect(() => {
    if (isFollowing) {
      setVisitValue(liveValue);
    }
  }, [isFollowing, liveValue]);

  return isFollowing ? liveValue : visitValue;
}
