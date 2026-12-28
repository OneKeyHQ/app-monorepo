import { hourNow } from './hours';

afterEach(() => {
  jest.useRealTimers();
});

it.each([
  [0, 'night'],
  [4, 'night'],
  [5, 'dawn'],
  [7, 'dawn'],
  [8, 'day'],
  [16, 'day'],
  [17, 'dusk'],
  [19, 'dusk'],
  [20, 'night'],
  [23, 'night'],
])('at %s it is %s', (hour, expected) => {
  jest.useFakeTimers({ now: new Date(2026, 0, 5, hour, 30) });
  expect(hourNow()).toBe(expected);
});
