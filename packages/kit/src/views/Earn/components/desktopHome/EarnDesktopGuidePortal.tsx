import type { ReactNode } from 'react';

// Native has no document to portal into: the folded guide draws where the
// home lays it out
export function EarnDesktopGuidePortal({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
