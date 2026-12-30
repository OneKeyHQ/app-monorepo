// Whether something has changed since it was first shown. What is there from the start does not arrive; what takes its
// place does.
import { useState } from 'react';

export function useMoved(value: unknown) {
  const [first] = useState(value);
  const [moved, setMoved] = useState(false);
  if (!moved && value !== first) setMoved(true);
  return moved ? '' : undefined;
}
