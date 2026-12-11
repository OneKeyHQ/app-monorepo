import type { ReactNode } from 'react';

import { EarnPhoneContent } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/phone/EarnSheetPhoneLayout';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Brings a small button's 30 pt to the 44 pt touch area on phones; the web
// has no hitSlop
export const EARN_PHONE_SMALL_BUTTON_HIT_SLOP = platformEnv.isNative
  ? { top: 7, bottom: 7 }
  : undefined;

/**
 * The phone design's withdraw sheet (P251-P270): the form, or the done view
 * that takes its place, in the phone's column. A wide native screen keeps it
 * at the phone's width, centered, the footer with it (12-06 Q6)
 */
export function EarnWithdrawPhoneLayout({ children }: { children: ReactNode }) {
  return <EarnPhoneContent>{children}</EarnPhoneContent>;
}
