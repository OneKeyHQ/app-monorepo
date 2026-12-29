import { createPerpsAccountCleanupFilter } from './accountSwitchCleanup';

describe('createPerpsAccountCleanupFilter', () => {
  it.each([
    ['0xaaa', '0xAAA', false],
    ['0xaaa', '0xbbb', true],
    ['0xaaa', null, true],
    [undefined, '0xaaa', false],
  ] as const)(
    'checks cache owner %s against %s',
    (accountAddress, next, expected) => {
      const shouldClear = createPerpsAccountCleanupFilter(next);
      expect(shouldClear({ accountAddress })).toBe(expected);
    },
  );
});
