import { rollSignGuardSlots } from './SignGuardWords';

// The slots' arithmetic is under test; the drawing is not.
jest.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => () => 0 },
}));
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('../SimilarAddressDialog/SignGuardIcon', () => ({
  __esModule: true,
  default: () => null,
}));

type ISlots = Parameters<typeof rollSignGuardSlots>[0];

const CONFIRM = { text: 'Confirm', color: '$textInverse' } as const;
const BUSY = { ...CONFIRM, isBusy: true } as const;

describe('rollSignGuardSlots', () => {
  const shown: ISlots = [
    { id: 0, key: 'confirm', words: CONFIRM, role: 'shown', delay: 0 },
  ];

  it('lets the words leave and rolls the new ones in after them', () => {
    expect(rollSignGuardSlots(shown, 'busy', BUSY)).toEqual([
      { ...shown[0], role: 'leaving' },
      { id: 1, key: 'busy', words: BUSY, role: 'entering', delay: 80 },
    ]);
  });

  it('brings leaving words back from where they are instead of rolling them in again', () => {
    const sending = rollSignGuardSlots(shown, 'busy', BUSY);
    expect(rollSignGuardSlots(sending, 'confirm', CONFIRM)).toEqual([
      { id: 1, key: 'busy', words: BUSY, role: 'leaving', delay: 80 },
      { id: 0, key: 'confirm', words: CONFIRM, role: 'entering', delay: 0 },
    ]);
  });

  it('keeps the ids apart after words came back', () => {
    const back = rollSignGuardSlots(
      rollSignGuardSlots(shown, 'busy', BUSY),
      'confirm',
      CONFIRM,
    );
    const next = rollSignGuardSlots(back, 'checking', {
      text: 'Checking',
      color: '$textSubdued',
    });
    const ids = next.map((slot) => slot.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(next[next.length - 1]).toMatchObject({
      id: 2,
      key: 'checking',
      role: 'entering',
    });
  });
});
