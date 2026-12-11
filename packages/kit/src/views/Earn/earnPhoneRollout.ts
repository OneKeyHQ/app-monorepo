import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IEarnPhonePhaseName } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { useIsEarnDesktopDesign } from './hooks/useEarnLayout';

export type { IEarnPhonePhaseName };

// Where the phone design stands in this release (PHONE-BUILD-PLAN §4.6).
// There is no remote flag: a phase turns on with the release that ships it,
// and a rollback is a release that turns it off again. The old phone flow
// stays one release behind each switch
export const EARN_PHONE_ROLLOUT: Readonly<
  Record<IEarnPhonePhaseName, boolean>
> = {
  earnSheet: false,
  sheets: false,
  portfolio: false,
  home: false,
  loans: false,
  guide: false,
};

export const EARN_PHONE_PHASES: readonly IEarnPhonePhaseName[] = [
  'earnSheet',
  'sheets',
  'portfolio',
  'home',
  'loans',
  'guide',
];

type IEarnPhonePhaseOverride = Partial<Record<IEarnPhonePhaseName, boolean>>;

// The phases a phase builds on. The Loans tab sits on the phone home, and
// Your loans opens its cards in My portfolio; the guide starts on the phone
// home, runs its steps in the Earn panel and ends in My portfolio: a phase
// turned off, as for a rollback, takes the phases built on it along
export const EARN_PHONE_PHASE_NEEDS: Readonly<
  Partial<Record<IEarnPhonePhaseName, readonly IEarnPhonePhaseName[]>>
> = {
  loans: ['home', 'portfolio'],
  guide: ['home', 'portfolio', 'earnSheet'],
};

// A phase as set: this release's switch, or the dev settings' override
export function isEarnPhonePhaseOn(
  phase: IEarnPhonePhaseName,
  override?: IEarnPhonePhaseOverride,
): boolean {
  return override?.[phase] ?? EARN_PHONE_ROLLOUT[phase];
}

// A phase in effect: set, and so is every phase it builds on
export function isEarnPhonePhaseInEffect(
  phase: IEarnPhonePhaseName,
  override?: IEarnPhonePhaseOverride,
): boolean {
  const needs = EARN_PHONE_PHASE_NEEDS[phase];
  return (
    isEarnPhonePhaseOn(phase, override) &&
    (!needs ||
      needs.every((needed) => isEarnPhonePhaseInEffect(needed, override)))
  );
}

// A phase as this release ships it, or as dev settings set it for QA, in
// effect with the phases it builds on
export function useEarnPhonePhase(phase: IEarnPhonePhaseName): boolean {
  const [devSettings] = useDevSettingsPersistAtom();
  return isEarnPhonePhaseInEffect(
    phase,
    devSettings.enabled ? devSettings.settings?.earnPhonePhases : undefined,
  );
}

// The Earn panel in the phone design: native, and web under 768 px
// (useIsEarnDesktopDesign), once its phase is on
export function useIsEarnPhoneSheet(): boolean {
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isOn = useEarnPhonePhase('earnSheet');
  return !isEarnDesktopDesign && isOn;
}
