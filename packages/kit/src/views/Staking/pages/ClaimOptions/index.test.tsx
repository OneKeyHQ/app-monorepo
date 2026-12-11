/** @jest-environment jsdom */

import ClaimOptions from '.';

import { fireEvent, render, waitFor } from '@testing-library/react';

const mockClaim = jest.fn<Promise<void>, [unknown]>();
const mockAddTracking = jest.fn<Promise<void>, [unknown]>();
const mockRecord = jest.fn<Promise<void>, [unknown]>();
const mockPop = jest.fn();
const mockUnstakingLog = jest.fn<void, unknown[]>();

jest.mock('@onekeyhq/components', () => {
  const Page = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  Page.Header = () => null;
  Page.Body = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  return { Page };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: {
      accountId: 'account',
      networkId: 'btc--0',
      symbol: 'BTC',
      provider: 'babylon',
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: mockPop }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: {
      items: [{ id: 'request-1', amount: '1' }],
      token: {},
      network: {},
      claimApprove: {
        approveType: 'Legacy',
        approveTarget: '0xspender',
        tokenAddress: '0xtoken',
        symbol: 'USDu',
        decimals: 18,
      },
      claimFollowUp: { identity: 'convert-1' },
    },
    isLoading: false,
    run: jest.fn(),
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      addBabylonTrackingItem: (value: unknown) => mockAddTracking(value),
      babylonClaimRecord: (value: unknown) => mockRecord(value),
    },
  },
}));
jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalClaim: () => mockClaim,
}));
jest.mock('../../components/OptionList', () => ({
  OptionList: ({ onPress }: { onPress: (value: unknown) => void }) => (
    <button onClick={() => onPress({ item: { id: 'request-1', amount: '1' } })}>
      Select
    </button>
  ),
}));
jest.mock('../../components/PageFrame', () => ({
  PageFrame: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SimpleSpinnerSkeleton: () => null,
  isErrorState: () => false,
  isLoadingState: () => false,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: {
      page: { unstaking: (...args: unknown[]) => mockUnstakingLog(...args) },
    },
  },
}));
let mockIsEarnDesktopDesign = false;
// The jest components stub has no layout hooks: the page reads the phone
// design unless a test says otherwise
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout'),
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));

test('forwards the claim approval and server conversion metadata', async () => {
  mockClaim.mockReset().mockResolvedValue();
  const screen = render(<ClaimOptions />);
  fireEvent.click(screen.getByRole('button', { name: 'Select' }));
  await waitFor(() =>
    expect(mockClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        claimApprove: expect.objectContaining({
          approveTarget: '0xspender',
          tokenAddress: '0xtoken',
        }),
        claimFollowUp: { identity: 'convert-1' },
      }),
    ),
  );
});

test('retains a Babylon claim fact after its options page unmounts', async () => {
  mockClaim.mockReset().mockResolvedValue();
  mockAddTracking.mockReset().mockResolvedValue();
  mockRecord.mockReset().mockResolvedValue();
  mockPop.mockReset();
  const screen = render(<ClaimOptions />);
  fireEvent.click(screen.getByRole('button', { name: 'Select' }));
  await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));
  const params = mockClaim.mock.calls[0][0] as {
    onSubmitted: (
      txid: string,
      accountAddress: string,
      accountPublicKey: string,
    ) => Promise<void>;
  };
  screen.unmount();
  await params.onSubmitted('broadcast-tx', 'original-address', '02abcd');
  expect(mockAddTracking).toHaveBeenCalledWith(
    expect.objectContaining({
      txId: 'request-1',
      action: 'claim',
      accountId: 'account',
      networkId: 'btc--0',
    }),
  );
  await waitFor(() =>
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        identity: 'request-1',
        expectedAccountAddress: 'original-address',
        expectedAccountPublicKey: '02abcd',
      }),
    ),
  );
  expect(mockPop).not.toHaveBeenCalled();
});

test('does not wait for the Babylon remote record after local tracking', async () => {
  mockClaim.mockReset().mockResolvedValue();
  mockAddTracking.mockReset().mockResolvedValue();
  mockRecord.mockReset().mockImplementation(() => new Promise(() => {}));
  const screen = render(<ClaimOptions />);
  fireEvent.click(screen.getByRole('button', { name: 'Select' }));
  await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));
  const params = mockClaim.mock.calls[0][0] as {
    onSubmitted: (
      txid: string,
      accountAddress: string,
      accountPublicKey: string,
    ) => Promise<void>;
  };

  await expect(
    params.onSubmitted('broadcast-tx', 'original-address', '02abcd'),
  ).resolves.toBeUndefined();
  expect(mockRecord).toHaveBeenCalledTimes(1);
});

test.each([
  [false, 'P'],
  [true, 'D'],
] as const)(
  'names the layout a claim succeeds in (desktop design %s)',
  async (isEarnDesktopDesign, layout) => {
    mockIsEarnDesktopDesign = isEarnDesktopDesign;
    mockClaim.mockReset().mockResolvedValue();
    mockUnstakingLog.mockReset();
    const screen = render(<ClaimOptions />);
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));
    const params = mockClaim.mock.calls[0][0] as { onSuccess: () => void };
    params.onSuccess();
    expect(mockUnstakingLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout }),
    );
    mockIsEarnDesktopDesign = false;
  },
);
