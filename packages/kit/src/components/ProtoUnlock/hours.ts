// PROTO(unlock) — the hour behind the glass, dev-only (12-25). What is out there is felt and not drawn: the light it has at
// dawn, by day, at dusk and at night. Nothing stands in it.
import { useEffect, useState } from 'react';

export type IHour = 'dawn' | 'day' | 'dusk' | 'night';

const hourNow = (): IHour => {
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 20) return 'night';
  if (hour < 8) return 'dawn';
  return hour < 17 ? 'day' : 'dusk';
};

// It may be locked from one into the next. A tool can hold one.
export function useHour(held?: IHour) {
  const [hour, setHour] = useState(() => held ?? hourNow());
  useEffect(() => {
    const look = () => setHour(held ?? hourNow());
    look();
    const timer = setInterval(look, 60_000);
    globalThis.addEventListener('focus', look);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener('focus', look);
    };
  }, [held]);
  return hour;
}

const at = (hour: IHour) => `.unl-at[data-hour="${hour}"]`;
// --a1 to --a4 is the air from the top down to the line; --sun its light, how much of it and where; --c what the clouds take
// of it. Through a pale glass a dark sky goes gray: there the night is indigo.
export const HOURS_CSS = `
${at('dawn')} { --a1: #a9c4e4; --a2: #cfdaec; --a3: #f1dcd9; --a4: #fdeadb; --sun: 255 233 196; --lit: 1; --x: 24%; --y: 86%; --c: 255 244 236; }
${at('day')} { --a1: #6faae4; --a2: #a3cbf1; --a3: #d3e8f9; --a4: #eef7fd; --sun: 255 255 255; --lit: 0.8; --x: 66%; --y: 30%; --c: 255 255 255; }
${at('dusk')} { --a1: #6b7fb8; --a2: #a99cc6; --a3: #ecb6a6; --a4: #ffd3a6; --sun: 255 220 164; --lit: 1; --x: 77%; --y: 84%; --c: 255 206 186; }
${at('night')} { --a1: #3f51a0; --a2: #6a7cc4; --a3: #a3b0e0; --a4: #ccd4f0; --sun: 246 247 255; --lit: 0.85; --x: 71%; --y: 34%; --c: 196 206 240; }
.t_dark ${at('dawn')} { --a1: #141d33; --a2: #2d3652; --a3: #6d5663; --a4: #b98773; --sun: 240 190 150; --lit: 0.72; --c: 196 140 120; }
.t_dark ${at('day')} { --a1: #122b45; --a2: #254c6b; --a3: #4f7c97; --a4: #82a8b9; --sun: 206 230 238; --lit: 0.5; --c: 132 172 194; }
.t_dark ${at('dusk')} { --a1: #131730; --a2: #332c4e; --a3: #7f4c4f; --a4: #cf8759; --sun: 246 178 112; --lit: 0.72; --c: 190 108 88; }
.t_dark ${at('night')} { --a1: #070b1c; --a2: #111a38; --a3: #223158; --a4: #40527e; --sun: 186 200 236; --lit: 0.5; --c: 64 84 132; }
`;
