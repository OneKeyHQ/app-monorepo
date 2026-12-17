import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes';

import { handleSwapNavigation } from './useSwapNavigation';

const mockGetRootState = jest.fn<unknown, []>();
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: { getRootState: () => mockGetRootState() } },
}));

function modal(screen: string) {
  return { state: { routes: [{ state: { routes: [{ name: screen }] } }] } };
}

it.each([
  ['stock modal', [modal(EModalSwapRoutes.SwapMainLand)], true],
  [
    'funding over stock',
    [
      modal(EModalSwapRoutes.SwapMainLand),
      modal(EModalSwapRoutes.SwapStockFunding),
    ],
    true,
  ],
  [
    'another modal over funding',
    [
      modal(EModalSwapRoutes.SwapMainLand),
      modal(EModalSwapRoutes.SwapStockFunding),
      modal('OtherModal'),
    ],
    false,
  ],
] as const)('finds the active Swap modal for %s', (_name, modals, onTop) => {
  mockGetRootState.mockReturnValue({
    routes: [{ state: { routes: [{ name: 'Swap' }] } }, ...modals],
  });
  const callback = jest.fn();
  handleSwapNavigation(callback);
  expect(callback).toHaveBeenCalledWith(
    expect.objectContaining({
      isHasSwapModal: true,
      isSwapModalOnTheTop: onTop,
    }),
  );
});
