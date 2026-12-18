import { forwardRef } from 'react';

import type { IProtocolCardHandle, IProtocolCardProps } from './types';

// The card is the wide web layout (ProtocolCard.web.tsx); native screens never
// reach the table layout.
const ProtocolCard = forwardRef<IProtocolCardHandle, IProtocolCardProps>(
  () => null,
);
ProtocolCard.displayName = 'ProtocolCard';

export { ProtocolCard };
