/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import { useSwapSelectorAssetNetworks } from './useSwapSelectorAssetNetworks';

type IParams = Parameters<typeof useSwapSelectorAssetNetworks>[0];

const ethereum = { networkId: 'evm--1', name: 'Ethereum' } as ISwapNetwork;
const restored = [{ network: ethereum, fiatValue: '2.10' }];
const fresh = [{ network: ethereum, fiatValue: '3.50' }];
const loaded = { dataReady: true, refreshVersion: 0 };

function render(initialProps: Partial<IParams>) {
  return renderHook(
    (props: Partial<IParams>) =>
      useSwapSelectorAssetNetworks({
        assetNetworks: undefined,
        status: undefined,
        refreshVersion: 0,
        ...props,
      }),
    { initialProps },
  );
}

async function isPending(request?: Promise<unknown>) {
  const pending = Symbol('pending');
  return (await Promise.race([request, Promise.resolve(pending)])) === pending;
}

describe('useSwapSelectorAssetNetworks', () => {
  const { isExtension } = platformEnv;

  afterEach(() => {
    platformEnv.isExtension = isExtension;
  });

  it('opens the network page on restored values, then hands it the loaded ones', async () => {
    const { result, rerender } = render({ assetNetworks: restored });
    const { networkValues, networkValuesRequest } =
      result.current.getMoreNetworksValues();

    expect(networkValues).toEqual({ 'evm--1': '2.10' });
    expect(await isPending(networkValuesRequest)).toBe(true);

    rerender({ assetNetworks: fresh, status: loaded });

    await expect(networkValuesRequest).resolves.toEqual({ 'evm--1': '3.50' });
  });

  it('asks for nothing more once this launch has loaded them', () => {
    const { result } = render({ assetNetworks: fresh, status: loaded });

    expect(result.current.getMoreNetworksValues()).toEqual({
      networkValues: { 'evm--1': '3.50' },
      networkValuesRequest: undefined,
    });
  });

  it('waits for the reload after a finished swap', async () => {
    const { result, rerender } = render({
      assetNetworks: restored,
      status: loaded,
      refreshVersion: 1,
    });
    const { networkValues, networkValuesRequest } =
      result.current.getMoreNetworksValues();

    expect(networkValues).toEqual({ 'evm--1': '2.10' });
    expect(await isPending(networkValuesRequest)).toBe(true);

    rerender({
      assetNetworks: fresh,
      status: { dataReady: true, refreshVersion: 1 },
      refreshVersion: 1,
    });

    await expect(networkValuesRequest).resolves.toEqual({ 'evm--1': '3.50' });
  });

  it('waits when the loaded holdings no longer belong to the wallet', async () => {
    const { result } = render({ assetNetworks: undefined, status: loaded });
    const { networkValues, networkValuesRequest } =
      result.current.getMoreNetworksValues();

    expect(networkValues).toBeUndefined();
    expect(await isPending(networkValuesRequest)).toBe(true);
  });

  it('keeps restored networks out of the extension column, which pins them', () => {
    platformEnv.isExtension = true;
    const { result, rerender } = render({ assetNetworks: restored });

    expect(result.current.columnAssetNetworks).toBeUndefined();

    rerender({ assetNetworks: fresh, status: loaded });

    expect(result.current.columnAssetNetworks).toBe(fresh);
  });

  it('shows restored networks in the desktop column at once', () => {
    platformEnv.isExtension = false;
    const { result } = render({ assetNetworks: restored });

    expect(result.current.columnAssetNetworks).toBe(restored);
  });
});
