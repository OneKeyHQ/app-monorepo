import { createClock, stepClock } from './introStage.web';

const RUN = {
  pinTarget: undefined,
  startT: -100,
  held: false,
  restT: 1000,
  reduced: false,
  replay: 0,
  goals: {},
};
const FRAME_MS = 16;

describe('stepClock', () => {
  const play = (input: Partial<typeof RUN>, frames: number) => {
    const clock = createClock({ autoPlay: true, ...RUN });
    for (let frame = 1; frame <= frames; frame += 1) {
      stepClock(clock, frame * FRAME_MS, { ...RUN, ...input });
    }
    return clock;
  };

  it('keeps a run at its start while it is held', () => {
    const clock = play({ held: true }, 100);
    expect(clock.t).toBe(-100);
    expect(clock.playing).toBe(true);
  });

  it('passes through the pause before the run, and rests at its end', () => {
    expect(play({}, 5).t).toBe(-100 + 5 * FRAME_MS);

    const clock = play({}, 100);
    expect(clock.t).toBe(1000);
    expect(clock.playing).toBe(false);
  });

  it('cuts back to the start for a replay', () => {
    const clock = play({}, 100);
    const cut = stepClock(clock, 101 * FRAME_MS, {
      ...RUN,
      startT: 0,
      replay: 1,
    });
    expect(cut).toBe(true);
    expect(clock.t).toBe(0);
    expect(clock.playing).toBe(true);
  });
});
