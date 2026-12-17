import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { TokenSelectorSearchScene } from './tokenSelectorSearch';

const logTypes = expect.arrayContaining([
  expect.objectContaining({ type: 'server' }),
  expect.objectContaining({ type: 'local' }),
]);

describe('TokenSelectorSearchScene', () => {
  it('logs search metrics without the typed text', () => {
    const scene = new TokenSelectorSearchScene();
    const emitLog = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    const metrics = {
      resultCount: 3,
      networkId: 'evm--1',
      networkName: 'Ethereum',
      network: 'Ethereum',
      tokenRole: 'from',
      tokenListType: 'swap',
      direction: ESwapDirectionType.FROM,
      from: ESwapTabSwitchType.SWAP,
    };

    // A wider object, as a caller that still holds the text could pass.
    const widerParams = {
      ...metrics,
      query: 'abandon ability able about above absent',
    };

    scene.swapTokenSelectorSearch(widerParams);

    expect(emitLog).toHaveBeenCalledWith(
      'swapTokenSelectorSearch',
      [metrics],
      logTypes,
    );
  });
});
