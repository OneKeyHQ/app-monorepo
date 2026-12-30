import type { ReactNode } from 'react';

// Native never uses the desktop two-column window.
export function EarnColumnActions({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export const EarnColumnActionHost = EarnColumnActions;
