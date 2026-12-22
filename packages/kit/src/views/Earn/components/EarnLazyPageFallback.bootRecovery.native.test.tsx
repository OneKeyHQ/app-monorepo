/** @jest-environment jsdom */
import React from 'react';

import { render } from '@testing-library/react';

import { EarnLazyPageFallback } from './EarnLazyPageFallback';

const mockPageProps: Record<string, unknown>[] = [];

jest.mock('@onekeyhq/components', () => {
  const PageMock = Object.assign(
    ({
      children,
      ...rest
    }: {
      children?: React.ReactNode;
      [key: string]: unknown;
    }) => {
      mockPageProps.push(rest);
      return <div data-testid="mock-page">{children}</div>;
    },
    {
      Header: () => <div data-testid="mock-page-header" />,
      Body: ({ children }: { children?: React.ReactNode }) => (
        <div data-testid="mock-page-body">{children}</div>
      ),
    },
  );
  return {
    Page: PageMock,
    Spinner: () => <div data-testid="mock-spinner" />,
    Stack: ({ children }: { children?: React.ReactNode }) => (
      <div>{children}</div>
    ),
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNativeIOS26Plus: true,
  },
}));

describe('EarnLazyPageFallback iOS boot recovery opt-out', () => {
  beforeEach(() => {
    mockPageProps.length = 0;
  });

  it('opts out of iOS boot recovery main UI readiness on its loading-only Page', () => {
    render(<EarnLazyPageFallback />);
    expect(mockPageProps).toHaveLength(1);
    expect(mockPageProps[0]).toEqual(
      expect.objectContaining({
        reportIOSBootRecoveryReady: false,
      }),
    );
  });
});
