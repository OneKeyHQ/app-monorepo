/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';

import { EarnWindowSkeleton } from './EarnWindowSkeleton';

let mockColumns = true;
let mockRoute: { name: EModalStakingRoutes; params: object };
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => mockRoute,
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnWindowColumns: () => mockColumns,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Skeleton: Object.assign(Box, { BodyMd: Box }),
    XStack: Box,
    YStack: Box,
  };
});

it.each([
  {
    name: EModalStakingRoutes.ManagePosition,
    params: { earnOffers: { wide: true } },
  },
  { name: EModalStakingRoutes.EarnLoanRouter, params: { wide: true } },
])('holds the two columns only at desktop width for $name', (route) => {
  mockColumns = true;
  mockRoute = route;
  const view = render(<EarnWindowSkeleton />);
  expect(view.getByTestId('earn-loading-summary')).toBeTruthy();
  expect(view.getByTestId('earn-loading-position')).toBeTruthy();
  expect(view.getByTestId('earn-loading-action')).toBeTruthy();
  expect(view.getByTestId('earn-offer-loading-card-0')).toBeTruthy();
  expect(view.queryByRole('button')).toBeNull();
  mockColumns = false;
  view.rerender(<EarnWindowSkeleton />);
  expect(view.container.childElementCount).toBe(0);
});

it.each([
  { name: EModalStakingRoutes.ManagePosition, params: {} },
  {
    name: EModalStakingRoutes.ManagePosition,
    params: { earnOffers: { wide: true, narrow: true } },
  },
  { name: EModalStakingRoutes.EarnLoanRouter, params: { wide: false } },
])('skips the single-column route $name $params', (route) => {
  mockColumns = true;
  mockRoute = route;
  expect(render(<EarnWindowSkeleton />).container.childElementCount).toBe(0);
});
