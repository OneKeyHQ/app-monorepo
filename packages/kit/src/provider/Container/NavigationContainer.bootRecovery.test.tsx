/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { NavigationContainer } from './NavigationContainer';

const mockReportMainUIReady = jest.fn();

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () => ({
    useIOSBootRecoveryMainUILayout: () => {
      mockReportMainUIReady();
      return mockReportMainUIReady;
    },
  }),
);

jest.mock('@onekeyhq/components', () => ({
  NavigationContainer: ({ children }: { children?: ReactNode }) => (
    <div data-testid="nav-container">{children}</div>
  ),
  RouterEventProvider: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('@onekeyhq/kit/src/routes', () => ({
  RootNavigator: () => null,
}));

jest.mock('../../routes/config', () => ({
  useRouterConfig: () => ({
    containerProps: {},
    routerConfig: [],
  }),
}));

jest.mock('./TabFreezeOnBlurContainer', () => ({
  TabFreezeOnBlurContainer: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

describe('NavigationContainer boot recovery isolation', () => {
  beforeEach(() => {
    mockReportMainUIReady.mockClear();
  });

  it('does not attach a root boot-recovery layout hook when the active navigator renders a null lazy fallback', () => {
    const { getByTestId } = render(<NavigationContainer />);
    expect(getByTestId('nav-container')).toBeTruthy();
    expect(mockReportMainUIReady).not.toHaveBeenCalled();
  });
});
