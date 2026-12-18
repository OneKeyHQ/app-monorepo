import { isVerifiedEarnBalance } from './verifiedBalance';

it.each([
  ['0', true],
  ['0.000001', true],
  ['', false],
  ['  ', false],
  ['NaN', false],
  ['Infinity', false],
  ['-1', false],
  [undefined, false],
  [null, false],
  [0, false],
])('recognizes whether balance %s is usable', (balance, expected) => {
  expect(isVerifiedEarnBalance(balance)).toBe(expected);
});
