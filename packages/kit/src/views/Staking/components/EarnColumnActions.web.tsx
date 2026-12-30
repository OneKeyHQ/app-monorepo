import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

// Each window owns its host. A portal keeps the action in the form's React
// tree (including account and transaction contexts) but outside its scroller.
const Host = createContext<HTMLDivElement | null | undefined>(undefined);

export function EarnColumnActionHost({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  return (
    <Host.Provider value={element}>
      {children}
      <div ref={setElement} style={{ flexShrink: 0 }} />
    </Host.Provider>
  );
}

export function EarnColumnActions({ children }: { children: ReactNode }) {
  const host = useContext(Host);
  if (host === undefined) return <>{children}</>;
  return host ? createPortal(children, host) : null;
}
