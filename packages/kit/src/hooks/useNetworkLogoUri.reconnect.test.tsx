/** @jest-environment jsdom */

import * as React from 'react';
import type { ReactNode } from 'react';

import { act, render, waitFor } from '@testing-library/react';

import { useNetworkLogoUri } from './useNetworkLogoUri';

const mockGetNetwork = jest.fn<
  Promise<{ logoURI: string }>,
  [{ networkId: string }]
>();

jest.mock('@onekeyhq/components', () => {
  const deferred = jest.requireActual<
    typeof import('../../../components/src/hooks/useDeferredPromise')
  >('../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferred.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getNetworkSafe: (args: { networkId: string }) => mockGetNetwork(args),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { getLocalNetworkInfo: () => undefined },
}));

// React 19 exposes Activity at runtime, ahead of the installed React types.
const Activity = (
  React as typeof React & {
    Activity: React.ComponentType<{
      mode: 'visible' | 'hidden';
      children?: ReactNode;
    }>;
  }
).Activity;

beforeEach(() => mockGetNetwork.mockReset());

it('fetches the changed network logo after retained effects reconnect', async () => {
  mockGetNetwork.mockImplementation(async ({ networkId }) => ({
    logoURI: `logo:${networkId}`,
  }));
  const observed: { current?: string } = {};
  function Probe({ networkId }: { networkId: string }) {
    observed.current = useNetworkLogoUri({
      networkId,
      resumeOnEffectReconnect: true,
    });
    return null;
  }
  const view = render(
    <Activity mode="visible">
      <Probe networkId="custom--reconnect-a" />
    </Activity>,
  );
  await waitFor(() =>
    expect(observed.current).toBe('logo:custom--reconnect-a'),
  );
  view.rerender(
    <Activity mode="hidden">
      <Probe networkId="custom--reconnect-b" />
    </Activity>,
  );
  view.rerender(
    <Activity mode="visible">
      <Probe networkId="custom--reconnect-b" />
    </Activity>,
  );
  await waitFor(() =>
    expect(observed.current).toBe('logo:custom--reconnect-b'),
  );
  expect(mockGetNetwork).toHaveBeenCalledWith({
    networkId: 'custom--reconnect-b',
  });
  view.unmount();
});

it('does not replace the reconnected network with an older logo response', async () => {
  const old = Promise.withResolvers<{ logoURI: string }>();
  const current = Promise.withResolvers<{ logoURI: string }>();
  mockGetNetwork
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(current.promise);
  const observed: { current?: string } = {};
  function Probe({ networkId }: { networkId: string }) {
    observed.current = useNetworkLogoUri({
      networkId,
      resumeOnEffectReconnect: true,
    });
    return null;
  }
  const view = render(
    <Activity mode="visible">
      <Probe networkId="custom--late-a" />
    </Activity>,
  );
  await waitFor(() => expect(mockGetNetwork).toHaveBeenCalledTimes(1));
  view.rerender(
    <Activity mode="hidden">
      <Probe networkId="custom--late-b" />
    </Activity>,
  );
  view.rerender(
    <Activity mode="visible">
      <Probe networkId="custom--late-b" />
    </Activity>,
  );
  await waitFor(() => expect(mockGetNetwork).toHaveBeenCalledTimes(2));
  await act(async () => {
    current.resolve({ logoURI: 'logo:custom--late-b' });
    await current.promise;
  });
  await waitFor(() => expect(observed.current).toBe('logo:custom--late-b'));
  await act(async () => {
    old.resolve({ logoURI: 'logo:custom--late-a' });
    await old.promise;
  });
  expect(observed.current).toBe('logo:custom--late-b');
  view.unmount();
});
