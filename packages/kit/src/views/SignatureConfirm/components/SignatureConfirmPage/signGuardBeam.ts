// The checking button's border beam, the same on the phone and on desktop, the extension and the web.

// The window goes round once in 1.96 s. The beam fades in over 0.6 s, and out in 0.16 s: the button turns dark under it as
// the check ends, and a slower fade leaves smudged color on it.
export const SIGN_GUARD_BEAM_TURN_MS = 1960;
export const SIGN_GUARD_BEAM_FADE_IN_MS = 600;
export const SIGN_GUARD_BEAM_FADE_OUT_MS = 160;

// One check's light is shared by the buttons that show it in turn: a site's request opens on a placeholder page with a
// button of its own, and the confirmation then takes over in place with another. The light carries on round the new
// button from where it was, as bright as it was, rather than starting over: the run is kept while a button shows it,
// for 0.4 s after a button showing it goes away, and through the fade-out when it goes off.
const HANDOVER_MS = 400;
const beamRun = {
  startedAt: 0,
  leftAt: -Infinity,
  isHandedOver: false,
  live: 0,
};

// Called as a button's light comes on: how long the run has been going, and whether this button takes it over from one
// that has gone.
export function joinSignGuardBeam(now: number) {
  const keptFor = beamRun.isHandedOver
    ? HANDOVER_MS
    : SIGN_GUARD_BEAM_FADE_OUT_MS;
  const isKept = beamRun.live > 0 || now - beamRun.leftAt <= keptFor;
  if (!isKept) {
    beamRun.startedAt = now;
  }
  beamRun.live += 1;
  return {
    elapsed: now - beamRun.startedAt,
    isTakingOver: isKept && beamRun.isHandedOver,
  };
}

// Called as a button's light goes off (`isHandingOver` when the button itself goes away while the light is on).
export function leaveSignGuardBeam(now: number, isHandingOver: boolean) {
  beamRun.live = Math.max(beamRun.live - 1, 0);
  beamRun.leftAt = now;
  beamRun.isHandedOver = isHandingOver;
}

// How far the fade-in has come (ease-out) after `elapsed` ms of the run.
export function signGuardBeamFadeAt(elapsed: number) {
  const progress = Math.min(
    Math.max(elapsed / SIGN_GUARD_BEAM_FADE_IN_MS, 0),
    1,
  );
  return 1 - (1 - progress) ** 3;
}

// Colors sit still around the button, clockwise from its right end: magenta, violet and blue along the bottom, teal and
// green at the left end, blue and pink along the top, orange towards the right. The line takes them as one rainbow; the
// glow in patches, with faint light between, as the beam's colors sit along an edge.
const RAINBOW = [
  'rgb(240, 50, 180)',
  'rgb(100, 70, 255)',
  'rgb(40, 140, 255)',
  'rgb(30, 185, 170)',
  'rgb(50, 200, 80)',
  'rgb(40, 140, 255)',
  'rgb(255, 50, 100)',
  'rgb(255, 120, 40)',
  'rgb(240, 50, 180)',
];
const RAINBOW_AT = [0, 0.17, 0.3, 0.45, 0.52, 0.62, 0.72, 0.86, 1];
const SPOTS = [
  'rgba(240, 50, 180, 1)',
  'rgba(240, 50, 180, 0.25)',
  'rgba(100, 70, 255, 1)',
  'rgba(70, 105, 255, 0.3)',
  'rgba(40, 140, 255, 0.9)',
  'rgba(35, 160, 215, 0.25)',
  'rgba(30, 185, 170, 1)',
  'rgba(50, 200, 80, 1)',
  'rgba(45, 170, 170, 0.25)',
  'rgba(40, 140, 255, 0.85)',
  'rgba(150, 95, 180, 0.25)',
  'rgba(255, 50, 100, 1)',
  'rgba(255, 85, 70, 0.3)',
  'rgba(255, 120, 40, 1)',
  'rgba(248, 85, 110, 0.3)',
  'rgba(240, 50, 180, 1)',
];
const SPOTS_AT = [
  0, 0.08, 0.17, 0.24, 0.3, 0.38, 0.45, 0.52, 0.57, 0.62, 0.67, 0.72, 0.79,
  0.86, 0.93, 1,
];
// The turning window: about half the way round lit, full across a sixth of it, soft at both ends.
const WINDOW = [
  'rgba(0, 0, 0, 0)',
  'rgba(0, 0, 0, 0)',
  'rgba(0, 0, 0, 0.15)',
  'rgba(0, 0, 0, 0.5)',
  'rgba(0, 0, 0, 1)',
  'rgba(0, 0, 0, 1)',
  'rgba(0, 0, 0, 0.5)',
  'rgba(0, 0, 0, 0.15)',
  'rgba(0, 0, 0, 0)',
  'rgba(0, 0, 0, 0)',
];
const WINDOW_AT = [0, 0.38, 0.46, 0.53, 0.58, 0.74, 0.8, 0.87, 0.93, 1];

export const SignGuardBeamLook = {
  rainbow: RAINBOW,
  rainbowAt: RAINBOW_AT,
  spots: SPOTS,
  spotsAt: SPOTS_AT,
  window: WINDOW,
  windowAt: WINDOW_AT,
  // The light sits on the edge: a crisp 1.5 pt line where the window is, and a glow that reaches only 6 pt in, soft.
  lineWidth: 1.5,
  lineOpacity: 0.9,
  glowReach: 6,
  glowBlur: 5,
  glowOpacity: 0.45,
  // With Reduce Motion the whole edge breathes down to this and back, 0.8 s each way, instead of the window going round.
  breathLow: 0.4,
} as const;
