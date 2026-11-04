import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

// With a mouse and a keyboard, a malicious site's way ahead sits in the details, after the statement; the footer keeps
// only Reject.
export function SignGuardGoAheadPortal({
  children,
  target,
}: {
  children: ReactNode;
  target: HTMLElement;
}) {
  return createPortal(children, target);
}
