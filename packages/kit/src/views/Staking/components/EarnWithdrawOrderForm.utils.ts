import { useCallback } from 'react';

import { useEarnPhonePhase } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { isEarnDesktopDesignPlatform } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import type { IClaimableListItem } from '@onekeyhq/shared/types/staking';

/**
 * Whether a provider that withdraws per stake (Everstake SOL, Stakefish)
 * lists its stakes in the withdraw window, where the amount box is (STAKE-03,
 * D397). Native lists them too once the phone design's withdraw sheet ships
 * (P252-P256, `isPhoneSheetsOn`); until then it keeps the order picker.
 * Babylon's early withdrawal keeps its own two pages everywhere.
 */
export function isWithdrawOrderInWindow(
  provider: string,
  isPhoneSheetsOn = false,
) {
  return (
    (isEarnDesktopDesignPlatform() || isPhoneSheetsOn) &&
    getEarnProtocol(provider).getWithdrawOrderPresentation() === 'standard'
  );
}

/**
 * isWithdrawOrderInWindow with the phone design's phase read (Phase 2,
 * 'sheets'): what a withdraw entry asks before it opens the withdraw window
 * or the order picker
 */
export function useWithdrawOrderInWindow() {
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  return useCallback(
    (provider: string) => isWithdrawOrderInWindow(provider, isSheetsPhaseOn),
    [isSheetsPhaseOn],
  );
}

// A stake still activating or already on its way out is listed, never picked
export const isWithdrawOrderAvailable = (item: IClaimableListItem) =>
  !item.isPending &&
  !item.extra?.disabled &&
  item.extra?.activatesAt === undefined;
