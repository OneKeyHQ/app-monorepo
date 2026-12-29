import type { ReactNode } from 'react';

import type { IBulkSendAmountKeypadScopeProps } from './bulkSendAmountKeypadStore';

// The web and desktop keep the system keyboard: no in-app keys, nothing to ride on them
export function BulkSendAmountKeypadScope({
  children,
}: IBulkSendAmountKeypadScopeProps) {
  return children;
}

export function BulkSendAmountKeypadFooterLift({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
