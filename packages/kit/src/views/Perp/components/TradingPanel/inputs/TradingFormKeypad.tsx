import type { ReactNode } from 'react';

import type { ITradingKeypad } from './tradingKeypad';

// Web keeps the browser keyboard.
export function TradingFormKeypad(_props: {
  keypad: ITradingKeypad;
  inline?: boolean;
  action?: ReactNode;
}) {
  return null;
}
