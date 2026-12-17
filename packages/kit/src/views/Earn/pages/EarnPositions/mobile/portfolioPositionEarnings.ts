import { createContext, useContext } from 'react';

import type { IUsePortfolioEarningsResult } from '../../../hooks/usePortfolioEarnings';

/**
 * My portfolio's Total earned for its holdings (PORT-04): given once the
 * page has an answer (states B and C), none before it (state A)
 */
export type IPortfolioPositionEarnings = Pick<
  IUsePortfolioEarningsResult,
  'getPosition'
>;

export const PortfolioPositionEarningsContext = createContext<
  IPortfolioPositionEarnings | undefined
>(undefined);

export function usePortfolioPositionEarnings() {
  return useContext(PortfolioPositionEarningsContext);
}
