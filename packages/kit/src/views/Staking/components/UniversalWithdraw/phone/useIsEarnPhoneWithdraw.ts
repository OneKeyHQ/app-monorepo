import { useEarnPhonePhase } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';

/**
 * The phone design's withdraw sheet (P251-P270): native, and web under 768 px
 * (useIsEarnDesktopDesign), once Phase 2 ships. With the phase off, native
 * keeps the flow of the release before it
 */
export function useIsEarnPhoneWithdraw(): boolean {
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  return !isEarnDesktopDesign && isSheetsPhaseOn;
}
