/**
 * @jest-environment jsdom
 */
import type { ReactNode } from 'react';

import { Switch } from '.';

import { render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

const mockThumb = jest.fn<null, [object]>(() => null);
const mockTrack = jest.fn(({ children }: { children: ReactNode }) => children);
let mockActive = false;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

// Jest maps all @onekeyhq/components paths to the same module.
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  ...jest.requireActual<typeof import('../../utils/animationConstants')>(
    '../../utils/animationConstants',
  ),
  get TMSwitch() {
    return Object.assign(mockTrack, { Thumb: mockThumb });
  },
  SwitchStyledContext: {
    useStyledContext: () => ({ active: mockActive }),
  },
  useTheme: () => ({ neutral4: {}, bgAccent: {}, bgPrimary: {}, bg: {} }),
}));

describe('Switch thumb positioning', () => {
  it('keeps the desktop thumb on a single animation timeline in both directions', () => {
    platformEnv.isDesktop = true;
    mockActive = false;
    const { rerender } = render(
      <Switch testID="switch" size="small" value={false} />,
    );
    expect(mockTrack.mock.lastCall?.[0]).toMatchObject({
      containerType: 'inline-size',
    });
    for (const active of [true, false]) {
      mockActive = active;
      rerender(<Switch testID="switch" size="small" value={active} />);
      expect(mockThumb.mock.lastCall?.[0]).toMatchObject({
        animateOnly: ['transform'],
        left: 0,
        x: active ? 'calc(100cqw - 100%)' : 0,
      });
    }
  });

  it('leaves positioning to Tamagui outside desktop', () => {
    platformEnv.isDesktop = false;
    render(<Switch testID="switch" value />);
    expect(mockTrack.mock.lastCall?.[0]).not.toHaveProperty(
      'containerType',
      'inline-size',
    );
    expect(mockThumb.mock.lastCall?.[0]).not.toHaveProperty('x');
  });
});
