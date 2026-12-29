/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import { TokenListSkeleton } from './TokenListSkeleton';

jest.mock('@onekeyhq/components', () => ({
  Skeleton: ({ borderRadius }: { borderRadius?: string }) => (
    <span data-border-radius={borderRadius ?? ''} />
  ),
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

describe('TokenListSkeleton', () => {
  it('places the rounded change badge skeleton in the last column in three-column mode', () => {
    const { container } = render(
      <TokenListSkeleton count={1} bannerColumnMode="three" />,
    );
    const row = container.firstElementChild?.firstElementChild;
    const metricColumns = Array.from(row?.children ?? []).slice(1);

    expect(metricColumns).toHaveLength(3);
    expect(
      metricColumns.map((col) =>
        col.querySelector('span')?.getAttribute('data-border-radius'),
      ),
    ).toEqual(['', '', '$2']);
  });
});
