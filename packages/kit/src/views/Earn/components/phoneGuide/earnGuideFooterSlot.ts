import { createContext } from 'react';

import type { IEarnPhoneGuideCardProps } from './EarnPhoneGuideCard';
import type { IEarnWaysState } from '../EarnWaysRow/earnWays.types';

/** A step card; whoever draws it points it at its control */
export type IEarnGuideStepCard = Omit<
  IEarnPhoneGuideCardProps,
  'arrow' | 'arrowOffset'
>;

/**
 * What the guide adds at the Earn window's button (D121 to D124, P457 to
 * P460): its step card, beside the button where the offers' column leaves
 * room and over it elsewhere, and its ways row
 */
export type IEarnGuideFooterSlot = {
  card?: IEarnGuideStepCard;
  ways?: IEarnWaysState;
};

export const EarnGuideFooterSlotContext = createContext<
  IEarnGuideFooterSlot | undefined
>(undefined);
