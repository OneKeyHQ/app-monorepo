/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import {
  EARN_PHONE_PHASES,
  EARN_PHONE_ROLLOUT,
  isEarnPhonePhaseInEffect,
  isEarnPhonePhaseOn,
  useEarnPhonePhase,
  useIsEarnPhoneSheet,
} from './earnPhoneRollout';

import type { IEarnPhonePhaseName } from './earnPhoneRollout';

let mockDevSettings: {
  enabled: boolean;
  settings?: {
    earnPhonePhases?: Partial<Record<IEarnPhonePhaseName, boolean>>;
  };
} = { enabled: false };
let mockIsEarnDesktopDesign = false;

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));
jest.mock('./hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));

beforeEach(() => {
  mockDevSettings = { enabled: false };
  mockIsEarnDesktopDesign = false;
});

describe('the phone design phases (PHONE-BUILD-PLAN §4.6)', () => {
  // Mobile/small-screen phases stay off while only Desktop/Web redesign ships;
  // dev overrides can turn phases on while respecting phase dependencies.
  it('keeps every phone phase off by default in this release', () => {
    expect(EARN_PHONE_ROLLOUT).toEqual({
      earnSheet: false,
      sheets: false,
      portfolio: false,
      home: false,
      loans: false,
      guide: false,
    });
    expect([...EARN_PHONE_PHASES].toSorted()).toEqual(
      Object.keys(EARN_PHONE_ROLLOUT).toSorted(),
    );
  });

  it('turns a phase either way by its override, else as released', () => {
    expect(isEarnPhonePhaseOn('sheets')).toBe(false);
    expect(isEarnPhonePhaseOn('sheets', { sheets: true })).toBe(true);
    expect(isEarnPhonePhaseOn('earnSheet', { earnSheet: true })).toBe(true);
    expect(isEarnPhonePhaseOn('earnSheet', { sheets: true })).toBe(false);
  });

  it('takes a phase into effect only with the phases it builds on', () => {
    const allOn = { home: true, portfolio: true, loans: true };
    expect(isEarnPhonePhaseInEffect('loans', allOn)).toBe(true);
    expect(isEarnPhonePhaseInEffect('loans', { ...allOn, home: false })).toBe(
      false,
    );
    expect(
      isEarnPhonePhaseInEffect('loans', { ...allOn, portfolio: false }),
    ).toBe(false);
    // The dev settings' switch shows the phase as set
    expect(isEarnPhonePhaseOn('loans', { ...allOn, home: false })).toBe(true);
    // A phase builds on nothing it does not name
    expect(
      isEarnPhonePhaseInEffect('home', {
        home: true,
        portfolio: false,
        loans: false,
      }),
    ).toBe(true);
  });

  it('takes the guide into effect only with the home, My portfolio and the Earn panel', () => {
    const allOn = { home: true, portfolio: true, earnSheet: true, guide: true };
    expect(isEarnPhonePhaseInEffect('guide', allOn)).toBe(true);
    expect(isEarnPhonePhaseInEffect('guide', { ...allOn, home: false })).toBe(
      false,
    );
    expect(
      isEarnPhonePhaseInEffect('guide', { ...allOn, portfolio: false }),
    ).toBe(false);
    expect(
      isEarnPhonePhaseInEffect('guide', { ...allOn, earnSheet: false }),
    ).toBe(false);
    // As released, the guide is off
    expect(isEarnPhonePhaseInEffect('guide')).toBe(false);
  });

  it('reads a phase in effect through the hook', () => {
    mockDevSettings = {
      enabled: true,
      settings: {
        earnPhonePhases: { home: true, portfolio: false, loans: true },
      },
    };
    expect(renderHook(() => useEarnPhonePhase('loans')).result.current).toBe(
      false,
    );
    mockDevSettings = {
      enabled: true,
      settings: {
        earnPhonePhases: { home: true, portfolio: true, loans: true },
      },
    };
    expect(renderHook(() => useEarnPhonePhase('loans')).result.current).toBe(
      true,
    );
  });

  it('draws the phone panel where the desktop design is not drawn when enabled', () => {
    expect(renderHook(() => useIsEarnPhoneSheet()).result.current).toBe(false);
    mockDevSettings = {
      enabled: true,
      settings: { earnPhonePhases: { earnSheet: true } },
    };
    expect(renderHook(() => useIsEarnPhoneSheet()).result.current).toBe(true);
    mockIsEarnDesktopDesign = true;
    expect(renderHook(() => useIsEarnPhoneSheet()).result.current).toBe(false);
  });

  it("honors the dev settings' override only in dev mode", () => {
    mockDevSettings = {
      enabled: false,
      settings: { earnPhonePhases: { earnSheet: true } },
    };
    expect(renderHook(() => useIsEarnPhoneSheet()).result.current).toBe(false);
    mockDevSettings = { ...mockDevSettings, enabled: true };
    expect(renderHook(() => useIsEarnPhoneSheet()).result.current).toBe(true);
  });
});
